import "server-only";
import { DeleteObjectCommand, GetObjectCommand, HeadObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { getR2AccessKeyId, getR2AccountId, getR2Bucket, getR2SecretAccessKey } from "@/lib/env";

// One private bucket for every product, one folder per product slug (brand, covers, banners, pdf, audio).
let client: S3Client | undefined;

// Lazy so importing this module never reads env (build runs without .env.local).
export function getR2Client(): S3Client {
  client ??= new S3Client({
    region: "auto",
    endpoint: `https://${getR2AccountId()}.r2.cloudflarestorage.com`,
    credentials: { accessKeyId: getR2AccessKeyId(), secretAccessKey: getR2SecretAccessKey() },
  });
  return client;
}

/** Signed GET URL for a private object. Never log the result. */
export function signR2Get(
  key: string,
  expiresIn: number,
  opts: { contentType?: string; inline?: boolean } = {},
): Promise<string> {
  const command = new GetObjectCommand({
    Bucket: getR2Bucket(),
    Key: key,
    ResponseContentType: opts.contentType,
    ResponseContentDisposition: opts.inline === false ? "attachment" : opts.inline ? "inline" : undefined,
  });
  return getSignedUrl(getR2Client(), command, { expiresIn });
}

export async function putR2Object(key: string, body: Uint8Array, contentType: string): Promise<void> {
  await getR2Client().send(new PutObjectCommand({ Bucket: getR2Bucket(), Key: key, Body: body, ContentType: contentType }));
}

/** Signed PUT URL; type and exact size are part of the signature, so the browser cannot send anything else. */
export function signR2Put(key: string, contentType: string, contentLength: number, expiresIn: number): Promise<string> {
  const command = new PutObjectCommand({ Bucket: getR2Bucket(), Key: key, ContentType: contentType, ContentLength: contentLength });
  return getSignedUrl(getR2Client(), command, {
    expiresIn, signableHeaders: new Set(["content-type", "content-length"]), unhoistableHeaders: new Set(["content-type"]),
  });
}

/** Size of an uploaded object, or null when it does not exist. */
export async function headR2(key: string): Promise<{ size: number } | null> {
  try {
    const res = await getR2Client().send(new HeadObjectCommand({ Bucket: getR2Bucket(), Key: key }));
    return { size: res.ContentLength ?? 0 };
  } catch {
    return null;
  }
}

/** First `n` bytes of an object (magic-byte check after a browser upload). */
export async function readR2Head(key: string, n: number): Promise<Uint8Array> {
  const res = await getR2Client().send(new GetObjectCommand({ Bucket: getR2Bucket(), Key: key, Range: `bytes=0-${n - 1}` }));
  return res.Body ? res.Body.transformToByteArray() : new Uint8Array();
}

export async function deleteR2(key: string): Promise<void> {
  await getR2Client().send(new DeleteObjectCommand({ Bucket: getR2Bucket(), Key: key }));
}
