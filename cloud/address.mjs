import { z } from "zod";

const provider = z
  .string()
  .max(2048)
  .url()
  .refine((value) => {
    if (!URL.canParse(value)) return false;
    const url = new URL(value);
    return (
      url.protocol === "https:" &&
      !url.port &&
      !url.username &&
      !url.password &&
      /^(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|([a-z0-9-]+\.)?push\.apple\.com|[a-z0-9-]+\.notify\.windows\.com)$/.test(
        url.hostname,
      )
    );
  });
export const address = z.union([
  z.object({ fid: z.string().regex(/^[a-zA-Z0-9_-]{22}$/) }),
  z.object({
    endpoint: provider,
    keys: z.object({ auth: z.string().base64url(), p256dh: z.string().base64url() }),
  }),
]);

export function expiredDestination(error) {
  return (
    error?.statusCode === 404 ||
    error?.statusCode === 410 ||
    error?.code === "messaging/invalid-registration-token" ||
    error?.code === "messaging/registration-token-not-registered" ||
    error?.code === "messaging/installation-id-not-registered"
  );
}
