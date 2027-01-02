// Reproducible build of Shelfworn's streaming libarchive 3.8.12 + liblzma 5.8.5 + zlib + bzip2 WebAssembly binary.
// Usage: node tools/build-libarchive-wasm.mjs [--work dist/emsdk-work] [--jobs 2] [--to <folder>]
// Uses a portable Emscripten SDK inside the ignored work folder (never touches PATH or registry): there, `git clone --branch <PINNED.emsdk>
// https://github.com/emscripten-core/emsdk`, and in it `python emsdk.py install <PINNED.emsdk>` and `python emsdk.py activate <PINNED.emsdk>`.
// The same bytes come out of any folder: all is compiled from inside the work folder, by relative names. With --to they go elsewhere,
// to be compared with the ones that are kept (BUILT, which test/comics-unpack.test.mjs holds them to).
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { cp, mkdir, readFile, stat, writeFile } from 'node:fs/promises'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { sameAnywhere } from './ships.mjs'

const HERE = dirname(fileURLToPath(import.meta.url))
const ROOT = resolve(HERE, '..')

export const PINNED = Object.freeze({
  emsdk: '7.0.5',
  libarchive: {
    version: '3.8.12',
    url: 'https://github.com/libarchive/libarchive/releases/download/v3.8.12/libarchive-3.8.12.tar.gz',
    sha256: '6f7a14d9988277aa115ef9b6c83a4aaae8e0ff0aa5861ed1e743dbd81f4d7454'
  },
  xz: {
    version: '5.8.5',
    url: 'https://github.com/tukaani-project/xz/releases/download/v5.8.5/xz-5.8.5.tar.gz',
    sha256: '7393bd41ebac79c9817547f27b599a55db5574978f5902453f5a9e6665fec789'
  }
})

/** What comes out. Another version, or another option, changes it: then it is written down again. */
export const BUILT = Object.freeze({
  'shelfworn-archive.mjs': 'c135514e762aa9c8f5a02ae91d5b199400eb8a9dd1c0c9912b3eb836c3e392bf',
  'shelfworn-archive.wasm': 'c93f0276fadeb7d0b20e0b6b0e07c722da6a9d4db9a883e4dfeb680b350a6fe0'
})

const args = process.argv.slice(2)
const argVal = (/** @type {string} */ flag, /** @type {string} */ fallback) => {
  const i = args.indexOf(flag)
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback
}
const WORK = resolve(ROOT, argVal('--work', 'dist/emsdk-work'))
const JOBS = Math.max(1, Math.min(2, Number(argVal('--jobs', '2')) || 2))
const KEPT = join(ROOT, 'server/library/comics/vendor')
const OUT_DIR = resolve(ROOT, argVal('--to', KEPT))

const EMSDK_DIR = join(WORK, 'emsdk')
const EM_BIN = join(EMSDK_DIR, 'upstream', 'emscripten')
const EMCC = join(EM_BIN, process.platform === 'win32' ? 'emcc.exe' : 'emcc')
const EMAR = join(EM_BIN, process.platform === 'win32' ? 'emar.exe' : 'emar')
const EM_ENV = {
  ...process.env,
  EM_CONFIG: join(EMSDK_DIR, '.emscripten'),
  EM_CACHE: join(WORK, 'em-cache')
}

/** @param {string} cmd @param {string[]} argv @param {{ cwd?: string, env?: NodeJS.ProcessEnv }} [opts] */
function run(cmd, argv, opts = {}) {
  return new Promise((resolveDone, reject) => {
    const child = spawn(cmd, argv, { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, ...opts })
    /** @type {Buffer[]} */
    const out = []
    /** @type {Buffer[]} */
    const err = []
    child.stdout.on('data', (d) => out.push(d))
    child.stderr.on('data', (d) => err.push(d))
    child.on('error', reject)
    child.on('close', (code) => {
      if (code === 0) resolveDone(Buffer.concat(out).toString('utf8'))
      else reject(new Error(`${cmd} ${argv.slice(0, 4).join(' ')} failed (${code}):\n${Buffer.concat(err).toString('utf8').slice(-2000)}`))
    })
  })
}

/** By the name it has from inside the work folder, the same on every computer. @param {string} path */
const inWork = (path) => relative(WORK, path).replaceAll('\\', '/')
/** From there, so that where the folder is changes nothing. @param {string[]} argv */
const compile = (argv) => run(EMCC, [`-ffile-prefix-map=${WORK}=.`, '-ffile-reproducible', ...argv], { cwd: WORK, env: EM_ENV })

/** Downloads (if missing) and verifies pinned SHA-256 hash. @param {{ version: string, url: string, sha256: string }} spec @param {string} dest */
async function verifySource(spec, dest) {
  const exists = await stat(dest).then(() => true, () => false)
  if (!exists) {
    const res = await fetch(spec.url)
    if (!res.ok) throw new Error(`Download failed ${spec.url}: ${res.status}`)
    await writeFile(dest, Buffer.from(await res.arrayBuffer()))
  }
  const actual = createHash('sha256').update(await readFile(dest)).digest('hex')
  if (actual !== spec.sha256) throw new Error(`SHA-256 mismatch for ${dest}: expected ${spec.sha256}, got ${actual}`)
  return dest
}

/** Compiles a list of C files with bounded concurrency (`JOBS`). @param {{ src: string, obj: string, flags: string[] }[]} tasks */
async function compileAll(tasks) {
  let idx = 0, done = 0
  const workers = Array.from({ length: JOBS }, async () => {
    while (idx < tasks.length) {
      const t = tasks[idx++]
      const need = !(await stat(t.obj).then(() => true, () => false))
      if (need) await compile([...t.flags, '-c', inWork(t.src), '-o', inWork(t.obj)])
      done++
      if (done % 15 === 0 || done === tasks.length) console.log(`  compiled ${done}/${tasks.length}`)
    }
  })
  await Promise.all(workers)
}

const XZ_CONFIG_H = `
#pragma once
#define HAVE_CHECK_CRC32 1
#define HAVE_CHECK_CRC64 1
#define HAVE_CHECK_SHA256 1
#define HAVE_SMALL 1
#define HAVE_DECODERS 1
#define HAVE_DECODER_ARM 1
#define HAVE_DECODER_ARM64 1
#define HAVE_DECODER_ARMTHUMB 1
#define HAVE_DECODER_DELTA 1
#define HAVE_DECODER_IA64 1
#define HAVE_DECODER_LZMA1 1
#define HAVE_DECODER_LZMA2 1
#define HAVE_DECODER_POWERPC 1
#define HAVE_DECODER_RISCV 1
#define HAVE_DECODER_SPARC 1
#define HAVE_DECODER_X86 1
#define HAVE_INTTYPES_H 1
#define HAVE_LANGINFO_H 1
#define HAVE_LIMITS_H 1
#define HAVE_STDBOOL_H 1
#define HAVE_STDINT_H 1
#define HAVE_STDLIB_H 1
#define HAVE_STRING_H 1
#define HAVE_STRINGS_H 1
#define HAVE_SYS_STAT_H 1
#define HAVE_SYS_TYPES_H 1
#define HAVE_UNISTD_H 1
#define HAVE_UINTPTR_T 1
#define HAVE_BSWAP_16 1
#define HAVE_BSWAP_32 1
#define HAVE_BSWAP_64 1
#define HAVE_BUILTIN_BSWAPXX 1
#define HAVE_LZIP_DECODER 1
#define SIZEOF_SIZE_T 4
#define TUKLIB_FAST_UNALIGNED_ACCESS 1
#define ASSUME_RAM 128
#define PACKAGE_NAME "XZ Utils"
#define PACKAGE_BUGREPORT "xz@tukaani.org"
#define PACKAGE_URL "https://tukaani.org/xz/"
`

const LA_CONFIG_H = `
#pragma once
#define __LIBARCHIVE_CONFIG_H_INCLUDED 1
#define HAVE_BZLIB_H 1
#define HAVE_LIBBZ2 1
#define HAVE_LZMA_H 1
#define HAVE_LIBLZMA 1
#define HAVE_LZMA_STREAM_ENCODER_MT 0
#define HAVE_ZLIB_H 1
#define HAVE_LIBZ 1
#define HAVE_CTYPE_H 1
#define HAVE_DIRENT_H 1
#define HAVE_ERRNO_H 1
#define HAVE_FCNTL_H 1
#define HAVE_GRP_H 1
#define HAVE_INTTYPES_H 1
#define HAVE_LANGINFO_H 1
#define HAVE_LIMITS_H 1
#define HAVE_LOCALE_H 1
#define HAVE_PWD_H 1
#define HAVE_REGEX_H 1
#define HAVE_SIGNAL_H 1
#define HAVE_STDARG_H 1
#define HAVE_STDBOOL_H 1
#define HAVE_STDINT_H 1
#define HAVE_STDLIB_H 1
#define HAVE_STRINGS_H 1
#define HAVE_STRING_H 1
#define HAVE_SYS_IOCTL_H 1
#define HAVE_SYS_PARAM_H 1
#define HAVE_SYS_STAT_H 1
#define HAVE_SYS_TIME_H 1
#define HAVE_SYS_TYPES_H 1
#define HAVE_TIME_H 1
#define HAVE_UNISTD_H 1
#define HAVE_WCHAR_H 1
#define HAVE_WCTYPE_H 1
#define HAVE_DECL_INT32_MAX 1
#define HAVE_DECL_INT32_MIN 1
#define HAVE_DECL_INT64_MAX 1
#define HAVE_DECL_INT64_MIN 1
#define HAVE_DECL_INTMAX_MAX 1
#define HAVE_DECL_INTMAX_MIN 1
#define HAVE_DECL_SIZE_MAX 1
#define HAVE_DECL_SSIZE_MAX 1
#define HAVE_DECL_UINT32_MAX 1
#define HAVE_DECL_UINT64_MAX 1
#define HAVE_DECL_UINTMAX_MAX 1
#define HAVE_CHOWN 1
#define HAVE_CHROOT 1
#define HAVE_CTIME_R 1
#define HAVE_FCHDIR 1
#define HAVE_FCHMOD 1
#define HAVE_FCHOWN 1
#define HAVE_FCNTL 1
#define HAVE_FSEEKO 1
#define HAVE_FSTAT 1
#define HAVE_FTRUNCATE 1
#define HAVE_GETEUID 1
#define HAVE_GETGRGID_R 1
#define HAVE_GETPID 1
#define HAVE_GETPWNAM_R 1
#define HAVE_GETPWUID_R 1
#define HAVE_GMTIME_R 1
#define HAVE_LCHOWN 1
#define HAVE_LINK 1
#define HAVE_LOCALTIME_R 1
#define HAVE_LSTAT 1
#define HAVE_MBRTOWC 1
#define HAVE_MEMMOVE 1
#define HAVE_MEMSET 1
#define HAVE_MKDIR 1
#define HAVE_MKFIFO 1
#define HAVE_MKNOD 1
#define HAVE_MKSTEMP 1
#define HAVE_NL_LANGINFO 1
#define HAVE_OPENAT 1
#define HAVE_PIPE 1
#define HAVE_POLL 1
#define HAVE_READLINK 1
#define HAVE_SELECT 1
#define HAVE_SETENV 1
#define HAVE_SETLOCALE 1
#define HAVE_SIGACTION 1
#define HAVE_STATFS 1
#define HAVE_STATVFS 1
#define HAVE_STRCHR 1
#define HAVE_STRDUP 1
#define HAVE_STRERROR 1
#define HAVE_STRERROR_R 1
#define HAVE_STRFTIME 1
#define HAVE_STRNLEN 1
#define HAVE_STRRCHR 1
#define HAVE_SYMLINK 1
#define HAVE_TIMEGM 1
#define HAVE_TZSET 1
#define HAVE_UNSETENV 1
#define HAVE_UTIME 1
#define HAVE_UTIMES 1
#define HAVE_UTIMENSAT 1
#define HAVE_VFORK 1
#define HAVE_VPRINTF 1
#define HAVE_WCRTOMB 1
#define HAVE_WCSCMP 1
#define HAVE_WCSCPY 1
#define HAVE_WCSLEN 1
#define HAVE_WCTOMB 1
#define HAVE_WMEMCMP 1
#define HAVE_WMEMCPY 1
#define HAVE_WMEMMOVE 1
#define HAVE_EILSEQ 1
#define HAVE_INTMAX_T 1
#define HAVE_UINTMAX_T 1
#define HAVE_LONG_LONG_INT 1
#define HAVE_UNSIGNED_LONG_LONG_INT 1
#define HAVE_STRUCT_STAT_ST_MTIM_TV_NSEC 1
#define HAVE_STRUCT_TM_TM_GMTOFF 1
#define SIZEOF_WCHAR_T 4
#define STDC_HEADERS 1
#define TIME_WITH_SYS_TIME 1
#define LIBARCHIVE_VERSION_NUMBER 3008012
#define LIBARCHIVE_VERSION_STRING "3.8.12"
#define PLATFORM_CONFIG_H "config.h"
`

const XZ_SOURCES = [
  'check/check.c', 'check/crc32_small.c', 'check/crc64_small.c', 'check/sha256.c',
  'common/alone_decoder.c', 'common/auto_decoder.c', 'common/block_buffer_decoder.c',
  'common/block_decoder.c', 'common/block_header_decoder.c', 'common/block_util.c',
  'common/common.c', 'common/filter_buffer_decoder.c', 'common/filter_common.c',
  'common/filter_decoder.c', 'common/filter_flags_decoder.c', 'common/hardware_physmem.c',
  'common/index.c', 'common/index_decoder.c', 'common/index_hash.c', 'common/lzip_decoder.c',
  'common/stream_buffer_decoder.c', 'common/stream_decoder.c', 'common/stream_flags_common.c',
  'common/stream_flags_decoder.c', 'common/vli_decoder.c', 'common/vli_size.c',
  'delta/delta_common.c', 'delta/delta_decoder.c',
  'lz/lz_decoder.c',
  'lzma/lzma_decoder.c', 'lzma/lzma2_decoder.c',
  'simple/arm.c', 'simple/arm64.c', 'simple/armthumb.c', 'simple/ia64.c',
  'simple/powerpc.c', 'simple/riscv.c', 'simple/simple_coder.c', 'simple/simple_decoder.c',
  'simple/sparc.c', 'simple/x86.c'
]

const LA_SOURCES = [
  'archive_acl.c', 'archive_blake2s_ref.c', 'archive_blake2sp_ref.c', 'archive_check_magic.c',
  'archive_crc32.c', 'archive_cryptor.c', 'archive_digest.c', 'archive_entry.c',
  'archive_entry_copy_stat.c', 'archive_entry_link_resolver.c', 'archive_entry_sparse.c',
  'archive_entry_stat.c', 'archive_entry_strmode.c', 'archive_entry_xattr.c', 'archive_hmac.c',
  'archive_options.c', 'archive_pack_dev.c', 'archive_parse_date.c', 'archive_ppmd7.c',
  'archive_ppmd8.c', 'archive_random.c', 'archive_rb.c',
  'archive_read.c', 'archive_read_add_passphrase.c', 'archive_read_append_filter.c',
  'archive_read_open_memory.c', 'archive_read_set_format.c', 'archive_read_set_options.c',
  'archive_read_support_filter_bzip2.c', 'archive_read_support_filter_gzip.c',
  'archive_read_support_filter_none.c', 'archive_read_support_filter_xz.c',
  'archive_read_support_format_7zip.c', 'archive_read_support_format_empty.c',
  'archive_read_support_format_rar.c', 'archive_read_support_format_rar5.c',
  'archive_read_support_format_tar.c',
  'archive_string.c', 'archive_string_sprintf.c', 'archive_time.c',
  'archive_util.c', 'archive_version_details.c', 'archive_virtual.c', 'xxhash.c'
]

async function main() {
  const srcDir = join(WORK, 'src')
  const buildDir = join(WORK, 'build')
  const xzObjDir = join(buildDir, 'xz')
  const laObjDir = join(buildDir, 'la')
  await mkdir(srcDir, { recursive: true })
  await mkdir(xzObjDir, { recursive: true })
  await mkdir(laObjDir, { recursive: true })
  await mkdir(OUT_DIR, { recursive: true })

  console.log('1. Verifying pinned source hashes...')
  const laTar = await verifySource(PINNED.libarchive, join(srcDir, `libarchive-${PINNED.libarchive.version}.tar.gz`))
  const xzTar = await verifySource(PINNED.xz, join(srcDir, `xz-${PINNED.xz.version}.tar.gz`))

  const laSrc = join(srcDir, `libarchive-${PINNED.libarchive.version}`)
  const xzSrc = join(srcDir, `xz-${PINNED.xz.version}`)
  if (!(await stat(laSrc).then(() => true, () => false))) await run('tar', ['-xf', inWork(laTar), '-C', inWork(srcDir)], { cwd: WORK })
  if (!(await stat(xzSrc).then(() => true, () => false))) await run('tar', ['-xf', inWork(xzTar), '-C', inWork(srcDir)], { cwd: WORK })

  await writeFile(join(xzObjDir, 'config.h'), XZ_CONFIG_H)
  await writeFile(join(laObjDir, 'config.h'), LA_CONFIG_H)

  console.log(`2. Compiling liblzma ${PINNED.xz.version} decoders (${XZ_SOURCES.length} files, -j ${JOBS})...`)
  const xzFlags = [
    '-Os', '-DHAVE_CONFIG_H',
    `-I${inWork(xzObjDir)}`,
    `-I${inWork(join(xzSrc, 'src/common'))}`,
    `-I${inWork(join(xzSrc, 'src/liblzma/api'))}`,
    `-I${inWork(join(xzSrc, 'src/liblzma/common'))}`,
    `-I${inWork(join(xzSrc, 'src/liblzma/check'))}`,
    `-I${inWork(join(xzSrc, 'src/liblzma/lz'))}`,
    `-I${inWork(join(xzSrc, 'src/liblzma/rangecoder'))}`,
    `-I${inWork(join(xzSrc, 'src/liblzma/lzma'))}`,
    `-I${inWork(join(xzSrc, 'src/liblzma/delta'))}`,
    `-I${inWork(join(xzSrc, 'src/liblzma/simple'))}`
  ]
  const xzTasks = XZ_SOURCES.map((rel) => ({
    src: join(xzSrc, 'src/liblzma', rel),
    obj: join(xzObjDir, `${rel.replace(/[\\/]/g, '_')}.o`),
    flags: xzFlags
  }))
  await compileAll(xzTasks)
  const liblzmaA = join(buildDir, 'liblzma.a')
  await run(EMAR, ['rcsD', inWork(liblzmaA), ...xzTasks.map((t) => inWork(t.obj))], { cwd: WORK, env: EM_ENV })

  console.log(`3. Compiling libarchive ${PINNED.libarchive.version} read-only (${LA_SOURCES.length} files, -j ${JOBS})...`)
  const laFlags = [
    '-Os', '-DHAVE_CONFIG_H', '-sUSE_ZLIB=1', '-sUSE_BZIP2=1',
    `-I${inWork(laObjDir)}`,
    `-I${inWork(join(laSrc, 'libarchive'))}`,
    `-I${inWork(join(xzSrc, 'src/liblzma/api'))}`
  ]
  const laTasks = LA_SOURCES.map((rel) => ({
    src: join(laSrc, 'libarchive', rel),
    obj: join(laObjDir, `${rel.replace(/[\\/]/g, '_')}.o`),
    flags: laFlags
  }))
  await compileAll(laTasks)
  const libarchiveA = join(buildDir, 'libarchive.a')
  await run(EMAR, ['rcsD', inWork(libarchiveA), ...laTasks.map((t) => inWork(t.obj))], { cwd: WORK, env: EM_ENV })

  console.log('4. Linking shelfworn-archive.mjs + shelfworn-archive.wasm...')
  const madeDir = join(buildDir, 'made')
  await mkdir(madeDir, { recursive: true })
  const bridge = join(buildDir, 'bridge.c')
  await cp(join(HERE, 'libarchive-wasm/bridge.c'), bridge)
  const outJs = join(madeDir, 'shelfworn-archive.mjs')
  await compile([
    '-Os',
    '-sUSE_ZLIB=1',
    '-sUSE_BZIP2=1',
    '-sMODULARIZE=1',
    '-sEXPORT_ES6=1',
    '-sALLOW_MEMORY_GROWTH=1',
    '-sINITIAL_MEMORY=16777216',
    '-sMAXIMUM_MEMORY=268435456',
    '-sNO_EXIT_RUNTIME=1',
    '-sFILESYSTEM=0',
    '-sENVIRONMENT=web,worker,node',
    '-sEXPORTED_FUNCTIONS=["_malloc","_free","_sw_open_stream","_sw_open_memory","_sw_next_entry","_sw_entry_pathname","_sw_entry_size","_sw_entry_filetype","_sw_entry_is_encrypted","_sw_read_data","_sw_skip_data","_sw_has_encrypted","_sw_error_string","_sw_version_details","_sw_close"]',
    '-sEXPORTED_RUNTIME_METHODS=["UTF8ToString","HEAPU8"]',
    `-I${inWork(join(laSrc, 'libarchive'))}`,
    inWork(bridge),
    inWork(libarchiveA),
    inWork(liblzmaA),
    '-o', inWork(outJs)
  ])

  const generatedJs = await readFile(outJs, 'utf8')
  await writeFile(outJs, `// @ts-nocheck\n${generatedJs.replaceAll('\r\n', '\n')}`)
  await sameAnywhere([madeDir])
  let same = true
  for (const [name, known] of Object.entries(BUILT)) {
    const bytes = await readFile(join(madeDir, name))
    const hash = createHash('sha256').update(bytes).digest('hex')
    same &&= hash === known
    await writeFile(join(OUT_DIR, name), bytes)
    console.log(`  ${name} ${bytes.length} B ${hash}${hash === known ? '' : ' which is not the one written down'}`)
  }
  if (OUT_DIR !== KEPT) return void console.log(same ? 'The same bytes as the ones that are kept' : 'Not the ones that are kept')

  // Keep upstream license files in sync in licenses/
  await cp(join(laSrc, 'COPYING'), join(ROOT, 'licenses/libarchive.txt'))
  await cp(join(xzSrc, 'COPYING'), join(ROOT, 'licenses/xz.txt'))
  await cp(join(EMSDK_DIR, 'upstream/emscripten/LICENSE'), join(ROOT, 'licenses/emscripten.txt'))
  await cp(join(EMSDK_DIR, 'upstream/emscripten/system/lib/libc/musl/COPYRIGHT'), join(ROOT, 'licenses/musl.txt'))
  const portsDir = join(WORK, 'em-cache/ports')
  const zlibLic = join(portsDir, 'zlib/zlib-1.4/LICENSE')
  const bz2Lic = join(portsDir, 'bzip2/bzip2-1.0.6/LICENSE')
  if (await stat(zlibLic).then(() => true, () => false)) await cp(zlibLic, join(ROOT, 'licenses/zlib.txt'))
  if (await stat(bz2Lic).then(() => true, () => false)) await cp(bz2Lic, join(ROOT, 'licenses/bzip2.txt'))

}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error)
    process.exit(1)
  })
}
