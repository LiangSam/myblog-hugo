#!/usr/bin/env python3
"""picup：把 Markdown 里的本地图片直传到 Cloudflare R2，并替换成图床链接。

识别两种写法：
  1. 标准图片  ![说明](路径)   —— 绝对路径、~、相对路径（相对 md 所在目录）、file://、%20 都行
  2. 单独一行的图片路径         —— 把图片直接拖进编辑器时常见的样子

上传全部成功才改写文件；改写前先备份原 md。成功后把原图收进
~/Pictures/博客配图/YYYY-MM/ 归档：一篇文章有两张及以上的图，
再按文章文件名建一层子文件夹（--keep 不动，--trash 扔进废纸篓）。

配置：
  默认读取 ~/.config/picup/config.json（可用环境变量 PICUP_CONFIG 覆盖），字段：
    endpoint, bucket, access_key_id, secret_access_key, public_url
  可选字段：region（默认 "auto"）、prefix（默认 ""）。

用法：
  picup.py 文章.md [更多.md ...] [--dry-run] [--keep | --trash]
"""
import argparse
import datetime as dt
import hashlib
import hmac
import json
import mimetypes
import os
import re
import shutil
import sys
import urllib.error
import urllib.parse
import urllib.request

CONFIG_PATH = os.path.expanduser(os.environ.get("PICUP_CONFIG", "~/.config/picup/config.json"))
ARCHIVE = os.path.expanduser("~/Pictures/博客配图")
BACKUPS = os.path.join(ARCHIVE, ".md-backups")
EXTS = {".png", ".jpg", ".jpeg", ".gif", ".webp", ".svg", ".avif"}
CONTENT_TYPES = {
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".gif": "image/gif",
    ".webp": "image/webp",
    ".svg": "image/svg+xml",
    ".avif": "image/avif",
}

IMG_RE = re.compile(r"!\[([^\]]*)\]\(([^)\n]+)\)")
FENCE_RE = re.compile(r"^\s*(```|~~~)")


def resolve(raw, base):
    """把 Markdown 里写的路径解析成本地图片的绝对路径；不是本地图片就返回 None。"""
    s = raw.strip()
    if s.startswith("<") and s.endswith(">"):
        s = s[1:-1].strip()
    elif re.search(r'\s+"[^"]*"$', s):  # 去掉 ![](path "title") 里的 title
        s = re.sub(r'\s+"[^"]*"$', "", s)
    s = s.strip().strip("'\"")
    if re.match(r"^(https?:|data:|//)", s, re.I):
        return None
    if s.lower().startswith("file://"):
        s = s[7:]
    s = urllib.parse.unquote(s).replace("\\ ", " ")
    s = os.path.expanduser(s)
    if not os.path.isabs(s):
        s = os.path.join(base, s)
    s = os.path.realpath(s)
    if os.path.splitext(s)[1].lower() in EXTS and os.path.isfile(s):
        return s
    return None


def scan(text, base):
    """逐行找出本地图片，返回 [(行号, 类型, 匹配信息, 绝对路径)]。代码块里的不算。"""
    hits, fenced = [], False
    for i, line in enumerate(text.split("\n")):
        if FENCE_RE.match(line):
            fenced = not fenced
            continue
        if fenced:
            continue
        found = False
        for m in IMG_RE.finditer(line):
            p = resolve(m.group(2), base)
            if p:
                hits.append((i, "md", m, p))
                found = True
        if not found and line.strip() and "](" not in line:
            p = resolve(line, base)
            if p:
                hits.append((i, "bare", None, p))
    return hits


def load_config():
    if not os.path.isfile(CONFIG_PATH):
        raise RuntimeError(
            "找不到配置文件：%s\n"
            "请创建该文件并填入 Cloudflare R2 的 endpoint / bucket / access_key_id / secret_access_key / public_url。"
            % CONFIG_PATH
        )
    with open(CONFIG_PATH, encoding="utf-8") as fh:
        cfg = json.load(fh)
    required = ("endpoint", "bucket", "access_key_id", "secret_access_key", "public_url")
    missing = [k for k in required if not str(cfg.get(k, "")).strip()]
    if missing:
        raise RuntimeError("配置文件缺少字段：%s" % "、".join(missing))
    return cfg


def _hmac_sha256(key, msg):
    return hmac.new(key, msg.encode("utf-8"), hashlib.sha256).digest()


def _sign_s3_put(cfg, key, data, content_type, now=None):
    """生成 Cloudflare R2 (S3 SigV4) PUT 请求的 URL 与请求头。"""
    now = now or dt.datetime.now(dt.timezone.utc)
    amz_date = now.strftime("%Y%m%dT%H%M%SZ")
    date_stamp = now.strftime("%Y%m%d")
    region = str(cfg.get("region") or "auto").strip()
    service = "s3"

    parsed = urllib.parse.urlparse(cfg["endpoint"].strip().rstrip("/"))
    if not parsed.scheme or not parsed.netloc:
        raise RuntimeError("endpoint 格式不正确：%s" % cfg["endpoint"])
    host = parsed.netloc
    base_path = parsed.path.rstrip("/")
    full_path = "%s/%s/%s" % (base_path, cfg["bucket"].strip(), key.lstrip("/"))
    canonical_uri = "/".join(urllib.parse.quote(seg, safe="-_.~") for seg in full_path.split("/"))
    url = "%s://%s%s" % (parsed.scheme, host, canonical_uri)

    payload_hash = hashlib.sha256(data).hexdigest()
    canonical_headers = (
        "content-type:%s\n"
        "host:%s\n"
        "x-amz-content-sha256:%s\n"
        "x-amz-date:%s\n"
    ) % (content_type, host, payload_hash, amz_date)
    signed_headers = "content-type;host;x-amz-content-sha256;x-amz-date"

    canonical_request = "\n".join([
        "PUT",
        canonical_uri,
        "",
        canonical_headers,
        signed_headers,
        payload_hash,
    ])
    credential_scope = "%s/%s/%s/aws4_request" % (date_stamp, region, service)
    string_to_sign = "\n".join([
        "AWS4-HMAC-SHA256",
        amz_date,
        credential_scope,
        hashlib.sha256(canonical_request.encode("utf-8")).hexdigest(),
    ])
    k_date = _hmac_sha256(("AWS4" + cfg["secret_access_key"].strip()).encode("utf-8"), date_stamp)
    k_region = _hmac_sha256(k_date, region)
    k_service = _hmac_sha256(k_region, service)
    k_signing = _hmac_sha256(k_service, "aws4_request")
    signature = hmac.new(k_signing, string_to_sign.encode("utf-8"), hashlib.sha256).hexdigest()

    headers = {
        "Content-Type": content_type,
        "x-amz-content-sha256": payload_hash,
        "x-amz-date": amz_date,
        "Authorization": (
            "AWS4-HMAC-SHA256 Credential=%s/%s, SignedHeaders=%s, Signature=%s"
            % (cfg["access_key_id"].strip(), credential_scope, signed_headers, signature)
        ),
    }
    return url, headers


def build_object_key(path, data, prefix="", today=None):
    today = today or dt.date.today()
    ext = os.path.splitext(path)[1].lower()
    digest = hashlib.md5(data).hexdigest()
    key = "%s/%s%s" % (today.strftime("%Y/%m"), digest, ext)
    prefix = str(prefix or "").strip("/")
    return "%s/%s" % (prefix, key) if prefix else key


def upload(path, cfg, timeout=120):
    with open(path, "rb") as fh:
        data = fh.read()
    ext = os.path.splitext(path)[1].lower()
    content_type = CONTENT_TYPES.get(ext) or mimetypes.guess_type(path)[0] or "application/octet-stream"
    key = build_object_key(path, data, prefix=cfg.get("prefix", ""))
    url, headers = _sign_s3_put(cfg, key, data, content_type)
    req = urllib.request.Request(url, data=data, headers=headers, method="PUT")
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            if not (200 <= r.status < 300):
                raise RuntimeError("HTTP %d" % r.status)
    except urllib.error.HTTPError as e:
        detail = e.read(300).decode("utf-8", errors="replace").strip()
        raise RuntimeError("HTTP %d %s" % (e.code, detail or e.reason))
    return "%s/%s" % (cfg["public_url"].strip().rstrip("/"), key)


def unique_dest(folder, name):
    stem, ext = os.path.splitext(name)
    dest, n = os.path.join(folder, name), 1
    while os.path.exists(dest):
        dest = os.path.join(folder, "%s-%d%s" % (stem, n, ext))
        n += 1
    return dest


def main():
    ap = argparse.ArgumentParser(description="上传 Markdown 里的本地图片并替换为图床链接")
    ap.add_argument("files", nargs="+", help="Markdown 文件")
    ap.add_argument("--dry-run", action="store_true", help="只列出会处理的图片，不上传、不改文件")
    g = ap.add_mutually_exclusive_group()
    g.add_argument("--keep", action="store_true", help="上传后原图留在原处")
    g.add_argument("--trash", action="store_true", help="上传后原图扔进废纸篓")
    args = ap.parse_args()

    jobs = []
    for f in args.files:
        f = os.path.abspath(os.path.expanduser(f))
        if not os.path.isfile(f):
            print("找不到文件：%s" % f)
            return 1
        with open(f, encoding="utf-8") as fh:
            text = fh.read()
        hits = scan(text, os.path.dirname(f))
        jobs.append((f, text, hits))

    images = []
    for _, _, hits in jobs:
        for h in hits:
            if h[3] not in images:
                images.append(h[3])

    for f, _, hits in jobs:
        print("%s：%d 处本地图片" % (os.path.basename(f), len(hits)))
        for i, kind, _, p in hits:
            print("  第 %d 行%s  %s" % (i + 1, "（单独路径）" if kind == "bare" else "", p))
    if not images:
        print("没有需要上传的本地图片。")
        return 0
    if args.dry_run:
        print("预览模式：共 %d 张图会上传，未做任何改动。" % len(images))
        return 0

    try:
        cfg = load_config()
    except Exception as e:
        print(str(e))
        return 1

    urls = {}
    for p in images:
        try:
            urls[p] = upload(p, cfg)
            print("  ↑ %s → %s" % (os.path.basename(p), urls[p]))
        except Exception as e:
            print("上传失败：%s（%s）。文件都没改。" % (p, e))
            return 1

    stamp = dt.datetime.now().strftime("%Y%m%d-%H%M%S")
    os.makedirs(BACKUPS, exist_ok=True)
    for f, text, hits in jobs:
        if not hits:
            continue
        shutil.copy2(f, os.path.join(BACKUPS, "%s.%s.md" % (os.path.splitext(os.path.basename(f))[0], stamp)))
        lines = text.split("\n")
        for i, kind, m, p in sorted(hits, key=lambda h: (h[0], -(h[2].start() if h[2] else 0))):
            if kind == "bare":
                indent = re.match(r"\s*", lines[i]).group(0)
                lines[i] = "%s![](%s)" % (indent, urls[p])
            else:
                line = lines[i]
                # 保留 ![](path "title") 里的 title，它会渲染成图注
                title = re.search(r'\s+"[^"]*"\s*$', m.group(2))
                lines[i] = line[:m.start()] + "![%s](%s%s)" % (m.group(1), urls[p], title.group(0).rstrip() if title else "") + line[m.end():]
        with open(f, "w", encoding="utf-8") as fh:
            fh.write("\n".join(lines))

    moved = 0
    if not args.keep:
        month = os.path.join(ARCHIVE, dt.date.today().strftime("%Y-%m"))
        where = set()
        for f, _, hits in jobs:
            mine = []
            for h in hits:
                if h[3] not in mine and os.path.isfile(h[3]):
                    mine.append(h[3])
            if not mine:
                continue
            if args.trash:
                target = os.path.expanduser("~/.Trash")
            elif len(mine) >= 2:  # 两张及以上：按文章建子文件夹
                target = os.path.join(month, os.path.splitext(os.path.basename(f))[0])
            else:
                target = month
            os.makedirs(target, exist_ok=True)
            for p in mine:
                shutil.move(p, unique_dest(target, os.path.basename(p)))
                moved += 1
            where.add("废纸篓" if args.trash else target)
        print("完成：上传 %d 张，原图 %d 张已移到 %s。" % (len(images), moved, "、".join(sorted(where))))
    else:
        print("完成：上传 %d 张，原图未动。" % len(images))
    print("原文备份在 %s" % BACKUPS)
    return 0


if __name__ == "__main__":
    sys.exit(main())
