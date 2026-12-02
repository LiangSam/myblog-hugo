#!/usr/bin/env python3
"""
本地静态加密 / 解密博客文章（AES-256-GCM + PBKDF2-HMAC-SHA256）。

用法：
  加密：python3 scripts/encrypt-post.py content/blog/某篇文章.md [--hint "提示词"]
  解密：python3 scripts/encrypt-post.py --decrypt content/blog/某篇文章.md

特点：
  - 使用本机 Hugo 把正文渲染成与站点一致的 HTML，再将 {"html": ..., "md": ...} 一起加密；
  - 提交到 GitHub 的文件里只有密文短代码，绝无明文；
  - 随时可以用 --decrypt 凭密码无损还原出原本的 Markdown 文本继续编辑。
"""

from __future__ import annotations

import argparse
import base64
import getpass
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.pbkdf2 import PBKDF2HMAC

REPO_ROOT = Path(__file__).resolve().parent.parent
ITERATIONS = 100_000


def split_frontmatter(text: str) -> tuple[str, str]:
    if not text.startswith("---\n"):
        raise ValueError("文章必须以 YAML frontmatter (---) 开头。")
    end = text.find("\n---\n", 4)
    if end == -1:
        end = text.find("\n---", 4)
        if end == -1:
            raise ValueError("找不到 frontmatter 结束标记 (---)。")
        return text[4:end], text[end + 4:].lstrip("\n")
    return text[4:end], text[end + 5:]


def set_fm_field(fm: str, key: str, value: str) -> str:
    pattern = re.compile(rf"^{re.escape(key)}:.*$", re.MULTILINE)
    line = f"{key}: {value}"
    if pattern.search(fm):
        return pattern.sub(line, fm, count=1)
    return fm.rstrip("\n") + "\n" + line


def remove_fm_field(fm: str, key: str) -> str:
    return re.sub(rf"(?m)^{re.escape(key)}:.*\n?", "", fm).rstrip("\n")


def derive_key(password: str, salt: bytes) -> bytes:
    kdf = PBKDF2HMAC(
        algorithm=hashes.SHA256(),
        length=32,
        salt=salt,
        iterations=ITERATIONS,
    )
    return kdf.derive(password.encode("utf-8"))


def encrypt_payload(data: dict, password: str) -> str:
    salt = os.urandom(16)
    iv = os.urandom(12)
    key = derive_key(password, salt)
    aesgcm = AESGCM(key)
    plaintext = json.dumps(data, ensure_ascii=False).encode("utf-8")
    ciphertext = aesgcm.encrypt(iv, plaintext, None)
    return base64.b64encode(salt + iv + ciphertext).decode("ascii")


def decrypt_payload(payload_b64: str, password: str) -> dict:
    raw = base64.b64decode(payload_b64)
    salt, iv, ciphertext = raw[:16], raw[16:28], raw[28:]
    key = derive_key(password, salt)
    aesgcm = AESGCM(key)
    plaintext = aesgcm.decrypt(iv, ciphertext, None)
    return json.loads(plaintext.decode("utf-8"))


def render_markdown_with_hugo(md_body: str) -> str:
    """用本机 Hugo 渲染单篇 Markdown 正文，保留全部站点渲染规则（图片、代码、表格等）。"""
    with tempfile.TemporaryDirectory(prefix="hugo-enc-") as tmpdir:
        tmp = Path(tmpdir)
        out_dir = tmp / "public"
        # 在独立临时内容目录下创建单篇渲染文件，复用站点主题与配置
        content_dir = tmp / "content"
        content_dir.mkdir(parents=True)
        (content_dir / "render-target.md").write_text(
            "---\ntitle: render-target\nslug: render-target\n---\n\n" + md_body,
            encoding="utf-8",
        )
        # 构造极简配置指向项目主题和 layouts
        cmd = [
            "hugo",
            "--source", str(REPO_ROOT),
            "--contentDir", str(content_dir),
            "--destination", str(out_dir),
            "--quiet",
        ]
        res = subprocess.run(cmd, capture_output=True, text=True)
        if res.returncode != 0:
            raise RuntimeError(f"Hugo 渲染失败：\n{res.stderr or res.stdout}")
        html_file = out_dir / "render-target" / "index.html"
        if not html_file.exists():
            # fallback: 查找任意生成的 index.html
            candidates = list(out_dir.rglob("index.html"))
            html_file = next((c for c in candidates if "render-target" in str(c)), None)
            if not html_file:
                raise RuntimeError("找不到 Hugo 渲染后的 HTML 文件。")
        full_html = html_file.read_text(encoding="utf-8")
        # 提取 <div class="post-content..."> ... </div></article>
        m = re.search(
            r'<div class="post-content[^"]*">\s*(.*?)\s*</div>\s*</article>',
            full_html,
            re.DOTALL,
        )
        if not m:
            raise RuntimeError("未能从 Hugo 输出中提取 .post-content 正文 HTML。")
        return m.group(1).strip()


def do_encrypt(path: Path, password: str, hint: str | None) -> None:
    text = path.read_text(encoding="utf-8")
    if "{{< encrypted " in text:
        print("这篇文章已经是加密状态了。如需重新编辑，请先运行 --decrypt。", file=sys.stderr)
        sys.exit(1)

    fm, body = split_frontmatter(text)
    body_stripped = body.strip()
    if not body_stripped:
        print("正文为空，无需加密。", file=sys.stderr)
        sys.exit(1)

    print("正在使用 Hugo 渲染正文 HTML...")
    rendered_html = render_markdown_with_hugo(body_stripped)
    payload_b64 = encrypt_payload({"html": rendered_html, "md": body_stripped}, password)

    fm = set_fm_field(fm, "encrypted", "true")
    if hint:
        safe_hint = hint.replace('"', '\\"')
        fm = set_fm_field(fm, "hint", f'"{safe_hint}"')

    new_content = f"---\n{fm}\n---\n\n{{{{< encrypted payload=\"{payload_b64}\" >}}}}\n"
    path.write_text(new_content, encoding="utf-8")
    print(f"加密完成：{path}")
    print("文件正文已替换为密文短代码，可以放心提交到 GitHub。")


def do_decrypt(path: Path, password: str) -> None:
    text = path.read_text(encoding="utf-8")
    m = re.search(r'\{\{<\s*encrypted\s+payload="([^"]+)"\s*>\}\}', text)
    if not m:
        print("未在文件中找到加密短代码。", file=sys.stderr)
        sys.exit(1)

    fm, _ = split_frontmatter(text)
    try:
        data = decrypt_payload(m.group(1), password)
    except Exception:
        print("解密失败：密码错误或密文已损坏。", file=sys.stderr)
        sys.exit(1)

    md_body = data.get("md")
    if not md_body:
        print("密文中不包含 Markdown 原文。", file=sys.stderr)
        sys.exit(1)

    fm = remove_fm_field(fm, "encrypted")
    new_content = f"---\n{fm}\n---\n\n{md_body}\n"
    path.write_text(new_content, encoding="utf-8")
    print(f"已还原为明文 Markdown：{path}")


def main() -> None:
    parser = argparse.ArgumentParser(description="博客文章静态加密 / 解密工具")
    parser.add_argument("file", help="要处理的 Markdown 文章路径")
    parser.add_argument("--decrypt", "-d", action="store_true", help="解密并还原为明文 Markdown")
    parser.add_argument("--password", "-p", help="密码（不传则交互式安全输入）")
    parser.add_argument("--hint", help="可选的密码提示语（加密时写入 frontmatter）")
    args = parser.parse_args()

    path = Path(args.file).resolve()
    if not path.exists():
        print(f"找不到文件：{path}", file=sys.stderr)
        sys.exit(1)

    password = args.password
    if not password:
        password = getpass.getpass("请输入密码: ")
        if not args.decrypt:
            confirm = getpass.getpass("请再次输入密码确认: ")
            if password != confirm:
                print("两次输入的密码不一致，已取消。", file=sys.stderr)
                sys.exit(1)
    if not password:
        print("密码不能为空。", file=sys.stderr)
        sys.exit(1)

    if args.decrypt:
        do_decrypt(path, password)
    else:
        do_encrypt(path, password, args.hint)


if __name__ == "__main__":
    main()
