#!/usr/bin/env python3
"""Name the frames of an Android native crash (Play Console / tombstone backtrace).

  scripts/symbolicate_native_crash.py <crash.txt> --symbols <dir-or-zip> [--symbols ...]
  scripts/symbolicate_native_crash.py <crash.txt> --local-realm [--reference <stripped CI librealm.so>]

--symbols takes native-debug-symbols.zip from a CI release job, or a directory of unstripped .so/.sym
files. Libraries are matched to frames by BuildId.

--local-realm is for builds whose librealm.so carried no symbols (releases before the realm patch that
drops Realm's POST_BUILD strip). It builds Realm's release lib locally (arm64), which has the same code
layout as CI because realm-core is prebuilt in the npm package, and uses it for librealm frames despite
the BuildId differing. With --reference, bytes around each PC are compared with the CI copy.
"""
import argparse
import glob
import os
import re
import shutil
import subprocess
import sys
import tempfile
import zipfile

REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
APP = os.path.join(REPO, "packages", "openchs-android")
REALM_JNI = os.path.join(APP, "node_modules/realm/binding/android/src/main/jniLibs/arm64-v8a/librealm.so")
FRAME = re.compile(r"#(\d+)\s+pc\s+(?:0x)?([0-9a-f]+)\s+([^\s!]+)(?:!([^\s]+?\.so))?(?:.*?BuildId:\s*([0-9a-f]+))?", re.I)


def ndk_bin(tool):
    sdk = os.environ.get("ANDROID_HOME") or os.path.expanduser("~/Library/Android/sdk")
    hits = sorted(glob.glob(f"{sdk}/ndk/*/toolchains/llvm/prebuilt/*/bin/{tool}"))
    if not hits:
        sys.exit(f"{tool} not found under {sdk}/ndk")
    return hits[-1]


def build_id(path):
    out = subprocess.run([ndk_bin("llvm-readelf"), "-n", path], capture_output=True, text=True).stdout
    m = re.search(r"Build ID:\s*([0-9a-f]+)", out)
    return m.group(1) if m else None


def parse(crash_file):
    frames = []
    for line in open(crash_file, errors="replace"):
        m = FRAME.search(line)
        if m:
            lib = m.group(4) or os.path.basename(m.group(3))
            frames.append(dict(n=int(m.group(1)), pc="0x" + m.group(2), lib=lib, build_id=m.group(5)))
    return frames


def index_symbols(sources, workdir):
    by_id = {}
    for src in sources:
        if src.endswith(".zip"):
            dest = tempfile.mkdtemp(dir=workdir)
            zipfile.ZipFile(src).extractall(dest)
            src = dest
        paths = [src] if os.path.isfile(src) else glob.glob(os.path.join(src, "**", "*"), recursive=True)
        for p in paths:
            if os.path.isfile(p) and re.search(r"\.so(\.sym|\.dbg)?$", p):
                bid = build_id(p)
                if bid:
                    by_id[bid] = p
    return by_id


def build_local_realm(workdir):
    backup = os.path.join(workdir, "librealm-backup.so")
    had = os.path.exists(REALM_JNI)
    if had:
        shutil.copy2(REALM_JNI, backup)
    try:
        print("Building Realm release lib for arm64 (a few minutes on first run)...", file=sys.stderr)
        subprocess.run(["./gradlew", "-q", "-PreactNativeArchitectures=arm64-v8a", ":realm:externalNativeBuildRelease"],
                       cwd=os.path.join(APP, "android"), check=True, stdout=subprocess.DEVNULL)
        out = os.path.join(workdir, "librealm-local-release.so")
        shutil.copy2(REALM_JNI, out)
    finally:
        if had:
            shutil.copy2(backup, REALM_JNI)
    sections = subprocess.run([ndk_bin("llvm-readelf"), "-S", out], capture_output=True, text=True).stdout
    if ".symtab" not in sections:
        sys.exit("Local Realm release lib has no .symtab: is patches/realm+12.14.2.patch applied (make deps)?")
    return out


def text_section(path, workdir):
    out = os.path.join(workdir, os.path.basename(path) + ".text")
    subprocess.run([ndk_bin("llvm-objcopy"), "-O", "binary", "--only-section=.text", path, out], check=True)
    addr = re.search(r"\.text\s+PROGBITS\s+([0-9a-f]+)",
                     subprocess.run([ndk_bin("llvm-readelf"), "-S", path], capture_output=True, text=True).stdout)
    return open(out, "rb").read(), int(addr.group(1), 16)


def symbolize(lib, pc):
    out = subprocess.run([ndk_bin("llvm-symbolizer"), f"--obj={lib}", "--demangle", "--inlining", pc],
                         capture_output=True, text=True).stdout.strip().split("\n")
    pairs = [(out[i], out[i + 1] if i + 1 < len(out) else "") for i in range(0, len(out), 2) if out[i]]
    short = lambda s: re.sub(r"^.*?/(node_modules/|realm-core/|realm/bindgen/|c\+\+/v1/)", r"\1", s)
    return [f"{fn}  ({short(loc)})" for fn, loc in pairs if fn != "??"]


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("crash")
    ap.add_argument("--symbols", action="append", default=[])
    ap.add_argument("--local-realm", action="store_true")
    ap.add_argument("--reference", help="stripped librealm.so from the CI build that crashed (layout check)")
    a = ap.parse_args()

    frames = parse(a.crash)
    if not frames:
        sys.exit("No '#NN pc ...' frames found")
    if a.local_realm and not a.reference:
        print("WARNING: --local-realm without --reference: nothing checks that the local Realm build matches the "
              "build that crashed, so librealm names may be wrong", file=sys.stderr)
    if a.reference and not a.local_realm:
        print("WARNING: --reference is only used with --local-realm; ignoring it", file=sys.stderr)
    workdir = tempfile.mkdtemp(prefix="native-crash-")
    by_id = index_symbols(a.symbols, workdir)
    local_realm = build_local_realm(workdir) if a.local_realm else None

    ref = None
    if local_realm and a.reference:
        ref_bid = build_id(a.reference)
        crash_bids = {f["build_id"] for f in frames if f["lib"] == "librealm.so"}
        if crash_bids and ref_bid not in crash_bids:
            print(f"WARNING: --reference BuildId {ref_bid} is not the crash's {crash_bids}", file=sys.stderr)
        (lt, lbase), (rt, rbase) = text_section(local_realm, workdir), text_section(a.reference, workdir)
        if lbase != rbase or len(lt) != len(rt):
            print("WARNING: local and CI .text differ in address/size; names below are unreliable", file=sys.stderr)
        ref = (lt, rt, lbase)

    for f in frames:
        lib = by_id.get(f["build_id"])
        note = ""
        if not lib and local_realm and f["lib"] == "librealm.so":
            lib, note = local_realm, " [local Realm build]"
            if ref:
                lt, rt, base = ref
                o = int(f["pc"], 16) - base
                if not 0 <= o < len(lt):
                    note += " pc is outside .text, bytes not checked"
                else:
                    # Up to 64 bytes each side of the pc, cut short at the ends of .text.
                    window = slice(max(0, o - 64), o + 64)
                    note += " bytes match CI" if lt[window] == rt[window] else " bytes DIFFER from CI near pc"
        print(f"#{f['n']:02} {f['pc']} {f['lib']}{note}")
        names = symbolize(lib, f["pc"]) if lib else []
        missing = f"(matched {os.path.basename(lib)}, but it has no symbol here)" if lib else "(no symbols for this BuildId)"
        for n in names or [missing]:
            print(f"      {n}")


if __name__ == "__main__":
    main()
