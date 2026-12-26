// enclawed adapter kit: compilers as contained build tools.
//
// A compiler (gcc, g++, cc, c++, clang, clang++, gfortran, nvcc, the MPI
// wrappers) run inside a contained build (../containment/build-mode.ts) is
// a build tool like make: what it compiles and links is the project's code,
// which runs inside the containment by design. What is read here is only the
// compiler's own command line and which program it is:
//
//   - the program is the machine's own: a name found in the system program
//     directories, or a path that resolves there or into a vendor toolchain
//     tree the containment shows read-only (CUDA in /usr/local/cuda-*, MPI in
//     /usr/local/<name>, /opt/*: ../containment/build-mode.ts
//     buildToolchainTrees), owned by the system and writable by no one else;
//   - no option makes it load another program or settings from a place the
//     run chooses (-B, plugins, specs, -wrapper, nvcc -ccbin outside the
//     system's directories, a response file @FILE or --options-file, clang
//     driver overrides);
//   - what it writes (-o, -MF, nvcc -odir/--keep-dir, the a.out or .o it makes
//     in the working directory without -o) lies in the project or the
//     session's scratch directory (mounted read-write in the run), or the
//     run's own private /tmp.
//
// The outputs it writes are returned: a later command of the same line may
// run the program it just built (contained, as any build's own programs).

import fs from "node:fs";
import path from "node:path";
import { BUILD_PROGRAM_DIRS, buildToolchainTrees } from "../containment/build-mode.js";
import { isInside, untrustedBinaryReason } from "./fs-probe.js";

/** Compiler names (a version suffix allowed: gcc-13, clang++-18). */
const COMPILER =
  /^(?:gcc|g\+\+|cc|c\+\+|clang|clang\+\+|gfortran|f95|nvcc|mpicc|mpicxx|mpic\+\+|mpiCC|mpifort|mpif90|mpif77)(?:-\d+(?:\.\d+)*)?$/;

export type CompileCtx = Readonly<{
  cwd: string;
  projectDir: string;
  realpathNearest: (p: string) => string;
  /** The session's scratch directories (validated: ./contained-exec.ts validScratchRoots). */
  scratch: readonly string[];
}>;

export type CompileRead =
  | Readonly<{
      ok: true;
      /** The compiler's name (its basename). */
      tool: string;
      /** Files it writes (absolute, as named): a later command of the line may run one. */
      outputs: readonly string[];
      /** Scratch directories it runs in or writes to (mounted read-write in the run). */
      scratch: readonly string[];
    }>
  | Readonly<{ ok: false; why: string }>;

class NotCompile extends Error {}
function no(why: string): never {
  throw new NotCompile(why);
}

/** Is this program word a compiler name (or a path ending in one)? */
export function compilerName(prog: string): boolean {
  return COMPILER.test(path.basename(prog));
}

/**
 * The compiler `prog` runs, when it is the machine's own (see the header), as
 * its real path; why not otherwise.
 */
export function compilerProgram(
  prog: string,
  cwd: string,
): { ok: true; real: string } | { ok: false; why: string } {
  let named: string | null = null;
  if (prog.includes("/")) {
    named = path.resolve(cwd, prog);
  } else {
    for (const d of BUILD_PROGRAM_DIRS) {
      const p = path.join(d, prog);
      try {
        const st = fs.statSync(p);
        if (st.isFile() && st.mode & 0o111) {
          named = p;
          break;
        }
      } catch {
        /* next */
      }
    }
    if (!named) {
      return { ok: false, why: `${prog} is not a program of this machine's system directories` };
    }
  }
  let real: string;
  try {
    real = fs.realpathSync(named);
  } catch {
    return { ok: false, why: `${prog.slice(0, 80)} does not exist` };
  }
  const trees = buildToolchainTrees().flatMap((t) => {
    try {
      return [fs.realpathSync(t)];
    } catch {
      return [];
    }
  });
  const inSystem =
    BUILD_PROGRAM_DIRS.some((d) => path.dirname(real) === d) ||
    /^\/usr\/(?:lib|libexec)\//.test(real);
  if (!inSystem && !trees.some((t) => isInside(t, real))) {
    return {
      ok: false,
      why: `${prog.slice(0, 80)} resolves to ${real.slice(0, 120)}, outside the system's and the vendor toolchains' directories`,
    };
  }
  const why = untrustedBinaryReason(named);
  if (why !== null) {
    return { ok: false, why: `${prog.slice(0, 80)} is not a system program (${why})` };
  }
  return { ok: true, real };
}

// Options that make a compiler load another program, plugin or settings file.
const LOADS =
  /^(?:-B|-fplugin|-specs|--specs|-wrapper|-iplugindir|-fpass-plugin|-ccc-|--gcc-toolchain|--gcc-install-dir|-mllvm|-fexec-charset=\/|-fuse-ld=.*\/|--ld-path|-no-canonical-prefixes)/;
// Options whose value is a file the compiler writes.
const WRITES_VALUE = new Set([
  "-o",
  "-MF",
  "--output-file",
  "-odir",
  "--output-directory",
  "--keep-dir",
]);
// nvcc options that pass a list of options to the host compiler or the linker.
const NVCC_PASS = new Set(["-Xcompiler", "--compiler-options", "-Xlinker", "--linker-options"]);
const NVCC_BINDIR = new Set(["-ccbin", "--compiler-bindir"]);
// Options of gcc/clang/nvcc that take the next word as their value (not an input file).
const TAKES_VALUE = new Set([
  "-x",
  "-I",
  "-L",
  "-l",
  "-D",
  "-U",
  "-include",
  "-isystem",
  "-iquote",
  "-idirafter",
  "-MT",
  "-MQ",
  "-arch",
  "-gencode",
  "--generate-code",
  "-code",
  "--gpu-architecture",
  "--gpu-code",
  "-std",
  "-Xptxas",
  "--ptxas-options",
  "-Xnvlink",
  "-Xarchive",
  "--maxrregcount",
  "-maxrregcount",
  "-t",
  "--threads",
]);

/**
 * Read a compiler's command line (see the header). `tool` is the compiler's
 * basename; `args` its arguments. Never throws.
 */
export function readCompile(tool: string, args: readonly string[], ctx: CompileCtx): CompileRead {
  try {
    const outputs: string[] = [];
    const scratchUsed = new Set<string>();
    const nvcc = tool.startsWith("nvcc");
    // A place it writes: the project, the session's scratch, or the run's private /tmp.
    const place = (word: string, what: string): string => {
      if (word === "" || /[*?[\]{}~$`\\]/.test(word)) {
        no(`${what} ${word.slice(0, 80)} is not one literal path`);
      }
      const abs = path.resolve(ctx.cwd, word);
      const real = ctx.realpathNearest(abs);
      const s = ctx.scratch.find((d) => isInside(d, real) || isInside(d, abs));
      if (s) {
        scratchUsed.add(s);
        return abs;
      }
      if (isInside(ctx.projectDir, real)) {
        return abs;
      }
      if (abs.startsWith("/tmp/") && !abs.startsWith("/tmp/claude-")) {
        return abs; // the containment's own /tmp: gone with the run
      }
      return no(`${what} ${abs.slice(0, 120)} is outside the project and the session's scratch`);
    };
    const checkLoad = (a: string) => {
      if (a.startsWith("@")) {
        no(`${tool} ${a.slice(0, 40)}: a response file is not read`);
      }
      if (LOADS.test(a) || (/^-(?:Wl,|Xlinker)/.test(a) && /plugin/i.test(a))) {
        no(`${tool} ${a.slice(0, 60)} makes it load another program, plugin or settings`);
      }
      if (a === "-Xclang" || a === "-load" || a === "-plugin") {
        no(`${tool} ${a} passes a plugin to the compiler`);
      }
    };
    let compileOnly = false;
    let hasO = false;
    let preprocessOnly = false;
    for (let i = 0; i < args.length; i++) {
      const a = args[i];
      checkLoad(a);
      if (nvcc && (a === "--options-file" || a === "-optf")) {
        no(`nvcc ${a}: a response file is not read`);
      }
      if (nvcc && NVCC_BINDIR.has(a.split("=")[0])) {
        const v = a.includes("=") ? a.slice(a.indexOf("=") + 1) : args[++i];
        const target = v ? path.resolve(ctx.cwd, v) : "";
        if (!v || !BUILD_PROGRAM_DIRS.some((d) => target === d || path.dirname(target) === d)) {
          no(
            `nvcc ${a} ${(v ?? "").slice(0, 60)}: a host compiler outside the system's directories`,
          );
        }
        continue;
      }
      if (nvcc && NVCC_PASS.has(a.split("=")[0])) {
        const v = a.includes("=") ? a.slice(a.indexOf("=") + 1) : args[++i];
        if (v === undefined) {
          no(`nvcc ${a} without a value`);
        }
        for (const x of v.split(",")) {
          checkLoad(x);
          if (/plugin/i.test(x) || x === "-o") {
            no(`nvcc ${a} ${x.slice(0, 40)} is not an option Enclawed reads`);
          }
        }
        continue;
      }
      const name = a.includes("=") && a.startsWith("--") ? a.slice(0, a.indexOf("=")) : a;
      if (WRITES_VALUE.has(name)) {
        const v = a.includes("=") && a.startsWith("--") ? a.slice(a.indexOf("=") + 1) : args[++i];
        if (v === undefined) {
          no(`${tool} ${a} without a value`);
        }
        const p = place(v, `${tool} ${name}`);
        if (name === "-o" || name === "--output-file") {
          hasO = true;
          outputs.push(p);
        }
        continue;
      }
      if (/^-o./.test(a) && !a.startsWith("-odir")) {
        hasO = true;
        outputs.push(place(a.slice(2), `${tool} -o`));
        continue;
      }
      if (
        a === "-c" ||
        a === "-S" ||
        a === "--compile" ||
        a === "-ptx" ||
        a === "-cubin" ||
        a === "-fatbin"
      ) {
        compileOnly = true;
      }
      if (a === "-E" || a === "-M" || a === "-MM" || a === "--version" || a === "-V") {
        preprocessOnly = true;
      }
      if (TAKES_VALUE.has(a)) {
        i++;
      }
    }
    // Without -o it writes in the working directory (a.out, or one object per source).
    if (!hasO && !preprocessOnly) {
      const d = place(".", `${tool} (its outputs, in the working directory)`);
      if (!compileOnly) {
        outputs.push(path.join(d, "a.out"));
      }
    } else {
      place(".", `${tool} (its working directory)`);
    }
    return { ok: true, tool, outputs, scratch: [...scratchUsed].toSorted() };
  } catch (err) {
    if (err instanceof NotCompile) {
      return { ok: false, why: err.message };
    }
    return { ok: false, why: `it could not be read (${(err as Error)?.message ?? err})` };
  }
}

/**
 * The session's scratch directories a contained build may mount read-write:
 * existing directories (real paths) owned by this user, writable by no one
 * else, below a directory of this user's that no one else may enter (Claude
 * Code's /tmp/claude-<uid> is 0700). Anything else is left out.
 */
/**
 * The shared temporary directories a scratch walk ends at: /tmp and /var/tmp, and their real paths
 * on macOS (/private/tmp, /private/var/tmp), where /tmp is a link: the walk went past them there,
 * reached a root-owned folder and refused every scratchpad, so every scratch file counted as one no
 * history keeps (a customer's Mac, 2026-12-11).
 */
const TMP_ROOTS = new Set(["/tmp", "/var/tmp", "/private/tmp", "/private/var/tmp"]);

export function validScratchRoots(dirs: readonly string[]): string[] {
  const uid = typeof process.getuid === "function" ? process.getuid() : -1;
  const out = new Set<string>();
  for (const d of dirs) {
    if (typeof d !== "string" || !path.isAbsolute(d)) {
      continue;
    }
    let real: string;
    try {
      real = fs.realpathSync(d);
    } catch {
      continue;
    }
    if (
      real === "/" ||
      TMP_ROOTS.has(real) ||
      (real.startsWith("/run/user/") && real.split("/").length <= 4)
    ) {
      continue;
    }
    let ok = false;
    let private0700 = false;
    for (let p = real; p !== "/" && !TMP_ROOTS.has(p); p = path.dirname(p)) {
      let st: fs.Stats;
      try {
        st = fs.lstatSync(p);
      } catch {
        ok = false;
        break;
      }
      if (!st.isDirectory() || st.uid !== uid || (st.mode & 0o022) !== 0) {
        ok = false;
        break;
      }
      ok = true;
      if ((st.mode & 0o077) === 0) {
        private0700 = true;
      }
      if (TMP_ROOTS.has(path.dirname(p))) {
        break;
      }
      // This user's runtime directory (/run/user/<uid>, made 0700 by the login
      // manager, where an adapter may keep its session temporary directory):
      // the walk ends there, as at a directory of /tmp.
      if (p === `/run/user/${uid}`) {
        break;
      }
    }
    if (ok && private0700) {
      out.add(real);
    }
  }
  return [...out].toSorted();
}
