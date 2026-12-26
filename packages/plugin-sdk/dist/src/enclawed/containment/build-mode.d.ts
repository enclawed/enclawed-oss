/** Directories the containment finds programs in (./plan.ts PROGRAM_DIRS). */
export declare const BUILD_PROGRAM_DIRS: string[];
/**
 * The toolchain a build may run besides the project-script tools: build
 * systems, compilers, binutils and what build scripts commonly call. A name
 * this host does not have is left out; a build that needs something missing
 * fails, which changes nothing.
 */
export declare const BUILD_TOOLCHAIN_PROGRAMS: string[];
/**
 * The read-only system trees a toolchain loads besides its programs' own
 * libraries: headers, compiler internals (cc1, collect2, crt files, libgcc),
 * static and shared libraries, CMake's modules and package files.
 */
export declare const BUILD_TOOLCHAIN_DIRS: string[];
/**
 * Where vendor toolchains install themselves (CUDA in /usr/local/cuda-*,
 * MPICH or Open MPI in /usr/local/<name>, /opt/rocm, /opt/intel,
 * /opt/nvidia/hpc_sdk): each entry of these directories is offered to a
 * build read-only, a link (/usr/local/cuda -> /etc/alternatives/cuda ->
 * /usr/local/cuda-13.1) with the links it goes through, unless it holds a
 * file that may hold a credential (buildToolchainTrees). /usr/local/etc and
 * /usr/local/src are configuration and sources, not toolchains: never.
 */
export declare const BUILD_TOOLCHAIN_PARENTS: string[];
/** Environment of every contained build: the tools that could reach the network told they cannot. */
export declare const BUILD_ENV: Readonly<Record<string, string>>;
/**
 * The toolchain trees of this host as directories to bind read-only. A tree
 * with another file system mounted below it (WSL mounts its GPU drivers under
 * /usr/lib) cannot be bound whole from a user namespace (the kernel refuses
 * a bind that would uncover what the inner mount hides): its subdirectories
 * are bound instead, each one holding a mount point split again, and the
 * mount points themselves are left out. Files directly in such a tree are
 * left out too (a build that needs one fails, which changes nothing).
 */
export declare function buildToolchainDirs(dirs?: readonly string[]): string[];
/**
 * The vendor toolchain trees offered to a build (BUILD_TOOLCHAIN_PARENTS):
 * each directory entry (bound read-only as it is) and each link to a
 * directory (shown with its chain of links), when the tree it leads to holds
 * no credential file. Walked once per process.
 */
export declare function buildToolchainTrees(parents?: readonly string[]): string[];
/** The program directories of the vendor trees a build sees (each tree's bin), for its PATH. */
export declare function buildToolchainPath(trees: readonly string[]): string[];
/**
 * The device nodes a GPU grant may show a contained build, and the driver
 * directories (read-only) the user-space driver loads from:
 *
 *   WSL:            /dev/dxg (the Windows GPU paravirtualization device),
 *                   /usr/lib/wsl/lib (libcuda, libdxcore, libd3d12) and
 *                   /usr/lib/wsl/drivers (the driver store);
 *   NVIDIA (Linux): /dev/nvidia[0-9]*, /dev/nvidiactl, /dev/nvidia-uvm,
 *                   /dev/nvidia-uvm-tools, /dev/nvidia-modeset,
 *                   /dev/nvidia-caps/*;
 *   DRM:            render nodes only (/dev/dri/renderD*), never the
 *                   display (card*) nodes.
 *
 * Device nodes give no file and no network access, but they reach the GPU
 * kernel driver (on WSL, through the hypervisor to the Windows host's
 * graphics driver): code in the build can use the GPU and the driver's full
 * request surface. So they are shown only to a contained build of a project
 * the person granted GPU use (never to a run with code pins, never by an
 * environment variable or a project file).
 */
export declare const GPU_DEVICE: RegExp;
export declare const GPU_DRIVER_DIRS: string[];
export type HostGpu = Readonly<{
    devices: readonly string[];
    dirs: readonly string[];
}>;
/** The GPU device nodes and driver directories this host has (empty when it has none). */
export declare function hostGpu(): HostGpu;
/** What a contained build without the GPU grant says when it fails on a host that has a GPU. */
export declare const NO_GPU_NOTICE = "this build ran without the GPU: the contained build shows no GPU device unless the person granted GPU use for this project";
