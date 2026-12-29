import {
  DeleteObjectCommand,
  GetObjectCommand,
  paginateListObjectsV2,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { z } from "zod";

export const storageEnvSchema = z.object({
  S3_ENDPOINT: z.url(),
  S3_REGION: z.string().default("auto"),
  S3_BUCKET: z.string().min(1),
  S3_ACCESS_KEY_ID: z.string().min(1),
  S3_SECRET_ACCESS_KEY: z.string().min(1),
});

export const DOWNLOAD_URL_SECONDS = 15 * 60;

export function createStorage(env: z.output<typeof storageEnvSchema>) {
  const Bucket = env.S3_BUCKET;
  const client = new S3Client({
    endpoint: env.S3_ENDPOINT,
    region: env.S3_REGION,
    credentials: { accessKeyId: env.S3_ACCESS_KEY_ID, secretAccessKey: env.S3_SECRET_ACCESS_KEY },
    forcePathStyle: true,
    // Fail a stuck request well before the job's lease runs out.
    requestHandler: {
      connectionTimeout: 3_000,
      requestTimeout: 10_000,
      throwOnRequestTimeout: true,
    },
    // Newer SDKs add checksums that some S3-compatible services don't accept.
    requestChecksumCalculation: "WHEN_REQUIRED",
    responseChecksumValidation: "WHEN_REQUIRED",
  });

  return {
    async put(key: string, body: Buffer, contentType: string): Promise<void> {
      await client.send(
        new PutObjectCommand({ Bucket, Key: key, Body: body, ContentType: contentType }),
      );
    },

    async get(key: string): Promise<Buffer> {
      const { Body } = await client.send(new GetObjectCommand({ Bucket, Key: key }));
      if (!Body) throw new Error(`Stored file ${key} has no content`);
      return Buffer.from(await Body.transformToByteArray());
    },

    /** Deleting a file that is already gone also succeeds. */
    async delete(key: string): Promise<void> {
      await client.send(new DeleteObjectCommand({ Bucket, Key: key }));
    },

    /** Lists files last changed before a date. */
    async *listOlderThan(date: Date, prefix = ""): AsyncGenerator<string> {
      for await (const page of paginateListObjectsV2({ client }, { Bucket, Prefix: prefix })) {
        for (const { Key, LastModified } of page.Contents ?? []) {
          if (Key && LastModified && LastModified < date) yield Key;
        }
      }
    },

    /** A temporary link that lets anyone holding it download this one file. */
    downloadUrl(
      key: string,
      filename: string,
      expiresInSeconds = DOWNLOAD_URL_SECONDS,
    ): Promise<string> {
      const command = new GetObjectCommand({
        Bucket,
        Key: key,
        ResponseContentDisposition: `attachment; filename="${filename}"`,
      });
      return getSignedUrl(client, command, { expiresIn: expiresInSeconds });
    },

    close: () => client.destroy(),
  };
}

export type Storage = ReturnType<typeof createStorage>;
