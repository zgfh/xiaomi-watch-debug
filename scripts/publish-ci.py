"""Publish installable artifacts from the latest successful main CI on node 205."""
import fcntl
import hashlib
import io
import json
import os
from pathlib import Path
import re
import subprocess
import tempfile
from zipfile import ZipFile

REPO = "zgfh/xiaomi-watch-debug"
PUBLIC = "https://watch.c.daozzg.com"
DOWNLOADS = Path("/var/lib/xiaomi-watch-diy/downloads")
CATALOGS = [DOWNLOADS / "catalog.json",
            Path("/root/code/xiaomi-watch-diy/server/downloads/catalog.json")]
PACKAGES = {
    "banddebug-rpk": ("banddebug", "BandDebug", ".rpk", "微应用调试 · BandDebug 基础版"),
    "banddebug-face-windows-native": ("banddebug-face", "BandDebugFace-Band9Pro", ".face", "表盘调试 · BandDebug 诊断表盘"),
}


def api(endpoint):
    return subprocess.check_output(["gh", "api", f"repos/{REPO}/actions/{endpoint}"], timeout=90)


def write_atomic(path, data):
    with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as tmp:
        try:
            tmp.write(data)
            tmp.flush()
            os.fchmod(tmp.fileno(), 0o644)
            os.replace(tmp.name, path)
        finally:
            Path(tmp.name).unlink(missing_ok=True)


def fetch(url):
    return subprocess.check_output(["curl", "-fsS", "--max-time", "60", url])


def publish():
    runs = json.loads(api("workflows/ci.yml/runs?branch=main&per_page=50"))
    run = next(r for r in runs["workflow_runs"] if r["event"] in ("push", "workflow_dispatch")
               and r["head_repository"]["full_name"] == REPO and r["head_branch"] == "main"
               and r["conclusion"] == "success")
    sha = run["head_sha"]
    if not re.fullmatch("[0-9a-f]{40}", sha):
        raise ValueError("Invalid commit SHA")
    version = f"{sha[:7]}-{run['id']}-{run['run_attempt']}"
    files = json.loads(api(f"runs/{run['id']}/artifacts?per_page=100"))["artifacts"]
    entries = []
    for artifact, (key, name, suffix, description) in PACKAGES.items():
        item, = [f for f in files if f["name"] == artifact and not f["expired"]]
        filename = f"{name}-{version}{suffix}"
        entry = dict(description=description, id=key, name=name, version=version, device_type="xiaomi-band-9-pro",
                     resource_type="quickapp" if suffix == ".rpk" else "watchface",
                     file=filename, download_url=f"{PUBLIC}/downloads/{filename}")
        entries.append((item, entry))
    receipt = DOWNLOADS.parent / ".last-verified-banddebug"
    identity = json.dumps([(i["id"], i["digest"], e["file"]) for i, e in entries]).encode()
    catalogs = [json.loads(p.read_bytes()) for p in CATALOGS]
    if (receipt.exists() and receipt.read_bytes() == identity
            and all((DOWNLOADS / e["file"]).is_file() and
                    all(e in c["resources"] for c in catalogs) for _, e in entries)):
        return

    packages = {}
    for item, entry in entries:
        archive = api(f"artifacts/{item['id']}/zip")
        if "sha256:" + hashlib.sha256(archive).hexdigest() != item["digest"]:
            raise ValueError(f"Archive digest mismatch: {item['name']}")
        suffix = Path(entry["file"]).suffix
        with ZipFile(io.BytesIO(archive)) as z:
            member, = [m for m in z.infolist() if m.filename.lower().endswith(suffix)]
            if not 0 < member.file_size <= 32 * 1024 * 1024:
                raise ValueError("Invalid package size")
            packages[entry["file"]] = z.read(member)

    # Share the existing publisher's lock for both resource catalogs.
    with (DOWNLOADS / ".publish-ci-face.lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        for name, data in packages.items():
            path = DOWNLOADS / name
            if path.exists() and path.read_bytes() != data:
                raise ValueError(f"File conflict: {name}")
        for name, data in packages.items():
            if not (DOWNLOADS / name).exists():
                write_atomic(DOWNLOADS / name, data)
        for path in CATALOGS:
            catalog = json.loads(path.read_bytes())
            for _, entry in entries:
                rows = [r for r in catalog["resources"] if r["file"] == entry["file"] or
                        (r["id"], r["version"]) == (entry["id"], version)]
                if len(rows) == 1 and "description" not in rows[0]:
                    rows[0]["description"] = entry["description"]
                if rows:
                    # The download catalog is served from watch.c, while the
                    # debug API is on xiaomi-watch.t. Reuse an existing
                    # catalog URL for an otherwise identical artifact.
                    existing = rows[0]
                    if (len(rows) == 1 and
                            {k: v for k, v in existing.items() if k != "download_url"} ==
                            {k: v for k, v in entry.items() if k != "download_url"} and
                            isinstance(existing.get("download_url"), str) and
                            existing["download_url"].endswith("/downloads/" + entry["file"])):
                        entry["download_url"] = existing["download_url"]
                    if rows != [entry]:
                        raise ValueError(f"Catalog conflict: {entry['file']}")
                if not rows:
                    catalog["resources"].append(entry)
            write_atomic(path, (json.dumps(catalog, ensure_ascii=False, indent=2) + "\n").encode())

    page = fetch(f"{PUBLIC}/download")
    for _, entry in entries:
        data = packages[entry["file"]]
        resource = json.loads(fetch(f"{PUBLIC}/v1/astrobox/resources/{entry['id']}/versions/{version}"))
        if (entry["file"].encode() not in page or fetch(entry["download_url"]) != data
                or resource["download_url"] != entry["download_url"]
                or resource["sha256"] != hashlib.sha256(data).hexdigest() or resource["size"] != len(data)):
            raise ValueError(f"Public download verification failed: {entry['file']}")
    write_atomic(receipt, identity)
    print(f"BandDebug {version} 已发布，共 {len(entries)} 个安装包。{PUBLIC}/download", flush=True)


if __name__ == "__main__":
    with (DOWNLOADS.parent / ".banddebug-poll.lock").open("a") as poll_lock:
        try:
            fcntl.flock(poll_lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            raise SystemExit(0)
        publish()
