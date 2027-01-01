import { Readable } from "node:stream";
import type { IncomingMessage, ServerResponse } from "node:http";
import { createApiApp } from "./app";
import { getPrisma } from "./db/prisma";

const globalForExpress = globalThis as unknown as {
  __spaExpressApp?: ReturnType<typeof createApiApp>;
};

function getExpressApp() {
  if (!globalForExpress.__spaExpressApp) {
    globalForExpress.__spaExpressApp = createApiApp();
  }
  return globalForExpress.__spaExpressApp;
}

export async function dispatchToExpress(request: Request): Promise<Response> {
  getPrisma();
  const app = getExpressApp();

  const url = new URL(request.url);
  const pathWithQuery = `${url.pathname}${url.search}`;

  const bodyBytes =
    request.method === "GET" || request.method === "HEAD"
      ? Buffer.alloc(0)
      : Buffer.from(await request.arrayBuffer());

  const reqStream = Readable.from(bodyBytes.length > 0 ? [bodyBytes] : []);
  const headersObj: Record<string, string> = {};
  request.headers.forEach((value, key) => {
    headersObj[key.toLowerCase()] = value;
  });
  if (bodyBytes.length > 0 && !headersObj["content-length"]) {
    headersObj["content-length"] = String(bodyBytes.length);
  }

  const fakeReq = Object.assign(reqStream, {
    url: pathWithQuery,
    originalUrl: pathWithQuery,
    method: request.method,
    headers: headersObj,
    socket: {
      remoteAddress:
        headersObj["x-forwarded-for"]?.split(",")[0]?.trim() || "127.0.0.1",
    },
    connection: {
      remoteAddress: "127.0.0.1",
    },
  }) as unknown as IncomingMessage;

  return new Promise<Response>((resolve, reject) => {
    const chunks: Buffer[] = [];
    const responseHeaders = new Headers();
    let statusCode = 200;
    let settled = false;

    const finish = () => {
      if (settled) return;
      settled = true;
      const body = Buffer.concat(chunks);
      resolve(
        new Response(body.length > 0 ? body : null, {
          status: statusCode,
          headers: responseHeaders,
        })
      );
    };

    const fakeRes = {
      statusCode: 200,
      headersSent: false,
      locals: {} as Record<string, unknown>,
      setHeader(name: string, value: string | string[]) {
        const lower = name.toLowerCase();
        if (Array.isArray(value)) {
          responseHeaders.delete(lower);
          for (const v of value) responseHeaders.append(lower, String(v));
        } else {
          responseHeaders.set(lower, String(value));
        }
        return fakeRes;
      },
      appendHeader(name: string, value: string | string[]) {
        const lower = name.toLowerCase();
        if (Array.isArray(value)) {
          for (const v of value) responseHeaders.append(lower, String(v));
        } else {
          responseHeaders.append(lower, String(value));
        }
        return fakeRes;
      },
      getHeader(name: string) {
        return responseHeaders.get(name.toLowerCase()) ?? undefined;
      },
      getHeaders() {
        const obj: Record<string, string> = {};
        responseHeaders.forEach((v, k) => {
          obj[k] = v;
        });
        return obj;
      },
      hasHeader(name: string) {
        return responseHeaders.has(name.toLowerCase());
      },
      removeHeader(name: string) {
        responseHeaders.delete(name.toLowerCase());
      },
      writeHead(
        code: number,
        reasonOrHeaders?: string | Record<string, string | string[]>,
        maybeHeaders?: Record<string, string | string[]>
      ) {
        statusCode = code;
        fakeRes.statusCode = code;
        const hdrs =
          typeof reasonOrHeaders === "object" ? reasonOrHeaders : maybeHeaders;
        if (hdrs) {
          for (const [k, v] of Object.entries(hdrs)) {
            fakeRes.setHeader(k, v);
          }
        }
        fakeRes.headersSent = true;
        return fakeRes;
      },
      write(chunk: Uint8Array | string) {
        if (chunk) {
          chunks.push(
            typeof chunk === "string" ? Buffer.from(chunk) : Buffer.from(chunk)
          );
        }
        return true;
      },
      end(chunk?: Uint8Array | string) {
        if (chunk) {
          chunks.push(
            typeof chunk === "string" ? Buffer.from(chunk) : Buffer.from(chunk)
          );
        }
        statusCode = fakeRes.statusCode || statusCode;
        fakeRes.headersSent = true;
        finish();
      },
      on() {
        return fakeRes;
      },
      once() {
        return fakeRes;
      },
      emit() {
        return false;
      },
      removeListener() {
        return fakeRes;
      },
    };

    const handler = app as unknown as (
      req: IncomingMessage,
      res: ServerResponse,
      next: (err?: unknown) => void
    ) => void;

    handler(fakeReq, fakeRes as unknown as ServerResponse, (err?: unknown) => {
      if (err) {
        reject(err);
        return;
      }
      if (!settled) {
        statusCode = 404;
        finish();
      }
    });
  });
}
