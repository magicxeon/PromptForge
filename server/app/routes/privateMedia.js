import { promises as fs, constants } from "node:fs";
import { pipeline } from "node:stream/promises";
export function verifyIdentity(req) {
  return async () => {
    const current = await req.reauthorizeIdentity?.();
    if (
      !req.actorContext?.userId ||
      current?.userId !== req.actorContext.userId
    )
      throw Object.assign(new Error(), {
        code: "auth_session_expired",
        statusCode: 401,
      });
    return current;
  };
}
export async function sendPrivate(req, res, file) {
  const verify = verifyIdentity(req);
  await verify();
  const handle = await fs.open(
    file.path,
    constants.O_RDONLY | (constants.O_NOFOLLOW || 0),
  );
  try {
    const { size } = await handle.stat();
    const range = req.headers.range;
    let start = 0,
      end = size - 1;
    if (range) {
      const m = /^bytes=(\d*)-(\d*)$/.exec(range);
      if (m && (m[1] || m[2])) {
        start = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2]));
        end = m[1] && m[2] ? Math.min(end, Number(m[2])) : end;
      } else start = size;
      if (
        !Number.isSafeInteger(start) ||
        !Number.isSafeInteger(end) ||
        end < start ||
        start >= size
      ) {
        res
          .set("Content-Range", "bytes */" + size)
          .status(416)
          .end();
        return;
      }
      res
        .set("Content-Range", "bytes " + start + "-" + end + "/" + size)
        .status(206);
    }
    res.set({
      "Content-Type": file.type,
      "Accept-Ranges": "bytes",
      "Content-Length": String(end - start + 1),
    });
    if (file.filename)
      res.set(
        "Content-Disposition",
        'attachment; filename="' + file.filename + '"',
      );
    if (req.method === "HEAD" || !size) return res.end();
    await pipeline(
      handle.createReadStream({ start, end, autoClose: false }),
      async function* (chunks) {
        for await (const chunk of chunks) {
          await verify();
          yield chunk;
        }
      },
      res,
    );
  } finally {
    await handle.close();
  }
}
