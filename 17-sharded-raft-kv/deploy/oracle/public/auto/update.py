"""Pull signed builds into the existing public Compose project. Run under systemd."""
import json
from pathlib import Path
import re
import shutil
import subprocess
import tarfile
import tempfile
import time

REPO = "jaiminjariwala/go-backend-mastery"
BASE = f"https://github.com/{REPO}/releases/download/raft-oracle"
HOST = "raft.193-122-230-228.sslip.io"
GH = "/usr/local/lib/raft-updater/gh"
FILES = ("raft", "guest", "site")
MIB = 1024 * 1024
SWITCH = Path(".switching")
LIVE = Path("site/version.json")
FAILED = Path(".rejected.json")


def run(*cmd, timeout=45):
    return subprocess.run(cmd, check=True, timeout=timeout, stdout=subprocess.PIPE).stdout


def download(directory, name, limit):
    target = directory / name
    run("curl", "-fsSL", "--proto", "=https", "--proto-redir", "=https",
        "--max-filesize", str(limit), "--connect-timeout", "10", "--max-time", "90",
        "-o", target, f"{BASE}/{name}", timeout=95)
    if not 0 < target.stat().st_size <= limit:
        raise ValueError(f"Unexpected size for {name}")
    return target


def version(path):
    data = json.loads(path.read_bytes())
    if (not re.fullmatch("[a-f0-9]{40}", data["commit"]) or
            any(type(data[k]) is not int or data[k] <= 0 for k in ("run", "attempt"))):
        raise ValueError("Invalid version")
    return data


def newer(candidate, path):
    if not path.exists():
        return True
    old = version(path)
    return (candidate["run"], candidate["attempt"]) > (old["run"], old["attempt"])


def unpack(archive, dest, candidate):
    # Ignore archive permissions and ownership. Never install host scripts or configuration.
    size = 0
    with tarfile.open(archive, "r:gz") as package:
        for i, entry in enumerate(package):
            path = Path(entry.name)
            if (i >= 2500 or ".." in path.parts or
                    not (path.parts[:1] == ("site",) or entry.name in ("guest", "raft"))):
                raise ValueError("Unexpected release path")
            if entry.isdir() and path.parts[0] == "site":
                (dest / path).mkdir(parents=True, exist_ok=True)
                continue
            size += entry.size
            if not entry.isfile() or size > 128 * MIB:
                raise ValueError("Unexpected file type or size")
            file = dest / path
            file.parent.mkdir(parents=True, exist_ok=True)
            with package.extractfile(entry) as source, file.open("xb") as out:
                shutil.copyfileobj(source, out)
            file.chmod(0o755 if entry.name in ("guest", "raft") else 0o644)
    if version(dest / LIVE) != candidate:
        raise ValueError("Version marker does not match the signed archive")
    for name in ("guest", "raft", "site/index.html"):
        if not (dest / name).is_file() or not (dest / name).stat().st_size:
            raise ValueError(f"Missing {name}")


def stage(directory, candidate):
    archive = download(directory, "raft.tar.gz", 48 * MIB)
    bundle = download(directory, "raft.sigstore.json", MIB)
    run(GH, "attestation", "verify", archive, "--bundle", bundle, "--repo", REPO,
        "--signer-workflow", f"{REPO}/.github/workflows/raft-oracle.yml",
        "--source-ref", "refs/heads/main", "--source-digest", candidate["commit"],
        "--deny-self-hosted-runners", timeout=90)
    unpack(archive, directory, candidate)


def compose(*args):
    return run("docker", "compose", "-p", "raft-public", *args)


def idle():
    container = compose("ps", "-q", "sessions").decode().strip()
    # Docker uses the PID column to filter the host process list by container.
    processes = run("docker", "top", container, "-eo", "pid,args").decode().split()
    return "/guest" in processes and "/raft" not in processes


def start():
    compose("up", "-d", "--no-build", "--pull", "never", "--wait",
            "--wait-timeout", "25", "sessions", "https")


def health(directory, candidate):
    # Reach the local Caddy through its real TLS name. Start a guest to exercise both binaries.
    def get(path, *flags):
        return run("curl", "-fsS", "--max-time", "22", "--resolve", f"{HOST}:443:127.0.0.1",
                   *flags, f"https://{HOST}{path}")

    if json.loads(get("/version.json", "--retry", "3", "--retry-connrefused")) != candidate:
        raise ValueError("Unexpected live version")
    if get("/") != Path("site/index.html").read_bytes():
        raise ValueError("Unexpected HTML")
    cookies = directory / "cookies"
    get("/api/session", "-H", "X-Raft-Demo: start", "-H", "Content-Type: application/json",
        "-d", "{}", "-c", cookies)
    for _ in range(6):
        shards = json.loads(get("/api/shards", "-b", cookies))["Shards"]
        if len(shards) == 2 and all(s["Online"] == 3 and s["Leader"] in (0, 1, 2) for s in shards):
            return
        time.sleep(1)
    raise RuntimeError("Cluster did not become ready")


def restore():
    # Also handles interruption between any two renames. Keep this idempotent.
    compose("stop", "https", "sessions")
    for name in FILES:
        backup = SWITCH / name
        live = Path(name)
        if backup.exists():
            if live.exists():
                live.rename(SWITCH / ("failed-" + name))
            backup.rename(live)
    start()
    (SWITCH / "version.json").replace(FAILED)
    shutil.rmtree(SWITCH)


def deploy(directory, candidate):
    if not idle():
        return
    SWITCH.mkdir()
    (SWITCH / "version.json").write_text(json.dumps(candidate))
    try:
        compose("stop", "https")
        if not idle():  # A visitor arrived during the final idle check.
            compose("start", "https")
            shutil.rmtree(SWITCH)
            return
        compose("stop", "sessions")
        for name in FILES:
            Path(name).rename(SWITCH / name)
            (directory / name).rename(name)
        start()
        health(directory, candidate)
    except Exception:
        restore()
        raise
    previous = Path(".previous")
    if previous.exists():
        shutil.rmtree(previous)
    SWITCH.rename(previous)
    print("Deployed", candidate["commit"])


def main():
    if SWITCH.exists():
        if (SWITCH / "version.json").exists():
            restore()
        else:
            shutil.rmtree(SWITCH)
    with tempfile.TemporaryDirectory(prefix=".incoming-", dir=".") as tmp:
        directory = Path(tmp)
        candidate = version(download(directory, "version.json", 1024))
        if not newer(candidate, LIVE) or not newer(candidate, FAILED):
            return
        if not idle():
            print("Active demo, deferring update")
            return
        if shutil.disk_usage(".").free < 512 * MIB:
            raise RuntimeError("Less than 512 MiB available")
        stage(directory, candidate)
        deploy(directory, candidate)


if __name__ == "__main__":
    main()
