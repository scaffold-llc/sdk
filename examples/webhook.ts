import { SignatureError, verifyCronRun, verifyWebhook } from "@scaffold-llc/sdk";

// A webhook endpoint for any server that hands you a Request: Next.js, Hono, Bun, Deno.
export async function webhook(request: Request): Promise<Response> {
  try {
    const event = await verifyWebhook(await request.text(), request.headers.get("scaffold-signature"), process.env.WEBHOOK_SECRET!);
    if (event.type === "deploy.live") console.log(`Deploy ${event.data.deploy_id} replaced ${event.data.replaced ?? "nothing"}`);
    if (event.type === "app_user.signed_up") console.log(`Welcome, ${event.data.user_id}`);
    return new Response(null, { status: 204 });
  } catch (error) {
    if (error instanceof SignatureError) return new Response(error.message, { status: 400 });
    throw error;
  }
}

// The path a cron job calls, here /api/cron.
export async function cron(request: Request): Promise<Response> {
  const run = await verifyCronRun(await request.text(), request.headers.get("scaffold-signature"), "/api/cron");
  console.log(`Run ${run.fire_id} of ${run.cron_job_id}, due at ${run.scheduled_at}`);
  return new Response(null, { status: 204 });
}
