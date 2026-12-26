/*
 * Shelfworn streaming bridge for libarchive 3.8.x (BSD-2-Clause) + liblzma (0BSD) + zlib + bzip2.
 * Enables ONLY read-only formats needed by Shelfworn: RAR4, RAR5, 7-Zip, TAR, and gzip/bzip2/xz/lzma filters.
 * Supports both callback-driven streaming reads (with seek/skip for 7z and large solid archives) and small memory buffers.
 */
#include <emscripten/emscripten.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>
#include "archive.h"
#include "archive_entry.h"

#define SW_CHUNK_SIZE (256 * 1024)

typedef struct {
  struct archive *a;
  struct archive_entry *entry;
  int handle;
  int64_t total_size;
  int64_t pos;
  uint8_t *buf;
} sw_ctx;

EM_JS(int, js_stream_read, (int handle, uint8_t *buf, int max_len, double pos), {
  if (!Module._swRead) return -1;
  return Module._swRead(handle, buf, max_len, pos);
});

static la_ssize_t cb_read(struct archive *a, void *client_data, const void **buff) {
  (void)a;
  sw_ctx *ctx = (sw_ctx *)client_data;
  if (ctx->pos >= ctx->total_size) {
    *buff = ctx->buf;
    return 0;
  }
  int64_t remain = ctx->total_size - ctx->pos;
  int want = remain < SW_CHUNK_SIZE ? (int)remain : SW_CHUNK_SIZE;
  int got = js_stream_read(ctx->handle, ctx->buf, want, (double)ctx->pos);
  if (got < 0) return -1;
  ctx->pos += got;
  *buff = ctx->buf;
  return (la_ssize_t)got;
}

static la_int64_t cb_skip(struct archive *a, void *client_data, la_int64_t request) {
  (void)a;
  sw_ctx *ctx = (sw_ctx *)client_data;
  if (request <= 0) return 0;
  int64_t remain = ctx->total_size - ctx->pos;
  int64_t step = request < remain ? request : remain;
  ctx->pos += step;
  return (la_int64_t)step;
}

static la_int64_t cb_seek(struct archive *a, void *client_data, la_int64_t offset, int whence) {
  (void)a;
  sw_ctx *ctx = (sw_ctx *)client_data;
  int64_t target = ctx->pos;
  if (whence == SEEK_SET) target = offset;
  else if (whence == SEEK_CUR) target = ctx->pos + offset;
  else if (whence == SEEK_END) target = ctx->total_size + offset;
  else return ARCHIVE_FATAL;
  if (target < 0) target = 0;
  if (target > ctx->total_size) target = ctx->total_size;
  ctx->pos = target;
  return (la_int64_t)ctx->pos;
}

static struct archive *new_reader(void) {
  struct archive *a = archive_read_new();
  if (!a) return NULL;
  archive_read_support_filter_none(a);
  archive_read_support_filter_gzip(a);
  archive_read_support_filter_bzip2(a);
  archive_read_support_filter_xz(a);
  archive_read_support_filter_lzma(a);
  archive_read_support_format_rar(a);
  archive_read_support_format_rar5(a);
  archive_read_support_format_7zip(a);
  archive_read_support_format_tar(a);
  archive_read_support_format_empty(a);
  return a;
}

EMSCRIPTEN_KEEPALIVE
sw_ctx *sw_open_stream(int handle, double total_size) {
  sw_ctx *ctx = (sw_ctx *)calloc(1, sizeof(sw_ctx));
  if (!ctx) return NULL;
  ctx->buf = (uint8_t *)malloc(SW_CHUNK_SIZE);
  ctx->a = new_reader();
  if (!ctx->buf || !ctx->a) {
    if (ctx->a) archive_read_free(ctx->a);
    free(ctx->buf);
    free(ctx);
    return NULL;
  }
  ctx->handle = handle;
  ctx->total_size = (int64_t)total_size;
  ctx->pos = 0;
  archive_read_set_read_callback(ctx->a, cb_read);
  archive_read_set_skip_callback(ctx->a, cb_skip);
  archive_read_set_seek_callback(ctx->a, cb_seek);
  archive_read_set_callback_data(ctx->a, ctx);
  if (archive_read_open1(ctx->a) != ARCHIVE_OK) {
    return ctx; /* Caller inspects sw_error_string / sw_has_encrypted and calls sw_close */
  }
  return ctx;
}

EMSCRIPTEN_KEEPALIVE
sw_ctx *sw_open_memory(const void *ptr, size_t len) {
  sw_ctx *ctx = (sw_ctx *)calloc(1, sizeof(sw_ctx));
  if (!ctx) return NULL;
  ctx->a = new_reader();
  if (!ctx->a) {
    free(ctx);
    return NULL;
  }
  archive_read_open_memory(ctx->a, ptr, len);
  return ctx;
}

EMSCRIPTEN_KEEPALIVE
int sw_next_entry(sw_ctx *ctx) {
  if (!ctx || !ctx->a) return -1;
  ctx->entry = NULL;
  int r = archive_read_next_header(ctx->a, &ctx->entry);
  if (r == ARCHIVE_OK) return 1;
  if (r == ARCHIVE_EOF) return 0;
  return -1;
}

EMSCRIPTEN_KEEPALIVE
const char *sw_entry_pathname(sw_ctx *ctx) {
  if (!ctx || !ctx->entry) return "";
  const char *p = archive_entry_pathname_utf8(ctx->entry);
  if (!p) p = archive_entry_pathname(ctx->entry);
  return p ? p : "";
}

EMSCRIPTEN_KEEPALIVE
double sw_entry_size(sw_ctx *ctx) {
  if (!ctx || !ctx->entry) return 0;
  if (!archive_entry_size_is_set(ctx->entry)) return -1;
  return (double)archive_entry_size(ctx->entry);
}

EMSCRIPTEN_KEEPALIVE
int sw_entry_filetype(sw_ctx *ctx) {
  if (!ctx || !ctx->entry) return 0;
  return (int)archive_entry_filetype(ctx->entry);
}

EMSCRIPTEN_KEEPALIVE
int sw_entry_is_encrypted(sw_ctx *ctx) {
  if (!ctx || !ctx->entry) return 0;
  return archive_entry_is_encrypted(ctx->entry) ? 1 : 0;
}

EMSCRIPTEN_KEEPALIVE
int sw_read_data(sw_ctx *ctx, void *out, int max_len) {
  if (!ctx || !ctx->a || max_len <= 0) return -1;
  la_ssize_t n = archive_read_data(ctx->a, out, (size_t)max_len);
  return (int)n;
}

EMSCRIPTEN_KEEPALIVE
int sw_skip_data(sw_ctx *ctx) {
  if (!ctx || !ctx->a) return -1;
  return archive_read_data_skip(ctx->a) == ARCHIVE_OK ? 0 : -1;
}

EMSCRIPTEN_KEEPALIVE
int sw_has_encrypted(sw_ctx *ctx) {
  if (!ctx || !ctx->a) return 0;
  return archive_read_has_encrypted_entries(ctx->a);
}

EMSCRIPTEN_KEEPALIVE
const char *sw_error_string(sw_ctx *ctx) {
  if (!ctx || !ctx->a) return "";
  const char *s = archive_error_string(ctx->a);
  return s ? s : "";
}

EMSCRIPTEN_KEEPALIVE
const char *sw_version_details(void) {
  return archive_version_details();
}

EMSCRIPTEN_KEEPALIVE
void sw_close(sw_ctx *ctx) {
  if (!ctx) return;
  if (ctx->a) archive_read_free(ctx->a);
  free(ctx->buf);
  free(ctx);
}
