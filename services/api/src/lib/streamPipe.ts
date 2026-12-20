import fsSync from 'node:fs';
import type { Request, Response } from 'express';

/**
 * Pipes a local file (or byte range) to an HTTP response while cleaning up
 * the underlying file descriptor if the client disconnects mid-stream.
 */
export function pipeFileStream(
  absPath: string,
  req: Request,
  res: Response,
  range?: { start: number; end: number },
): void {
  const stream = range
    ? fsSync.createReadStream(absPath, { start: range.start, end: range.end })
    : fsSync.createReadStream(absPath);

  const destroyOnClose = () => {
    if (!stream.destroyed) {
      stream.destroy();
    }
  };

  req.on('close', destroyOnClose);
  stream.on('close', () => {
    req.off('close', destroyOnClose);
  });
  stream.on('error', () => {
    req.off('close', destroyOnClose);
    if (!res.headersSent) {
      res.status(500).end();
    } else if (!res.writableEnded) {
      res.end();
    }
  });

  stream.pipe(res);
}
