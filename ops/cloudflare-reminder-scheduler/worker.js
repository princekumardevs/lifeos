export default {
  async scheduled(controller, env) {
    const secret = env.LIFEOS_REMINDER_SECRET;

    if (!secret || secret.length < 32) {
      throw new Error("Scheduler secret is not configured");
    }

    const response = await fetch(
      "https://<project-ref>.supabase.co/functions/v1/reminders",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${secret}`,
        },
        body: "{}",
        redirect: "manual",
        signal: AbortSignal.timeout(120000),
      }
    );

    if (response.status !== 200) {
      await response.body?.cancel();
      throw new Error(
        `Reminder worker failed: HTTP ${response.status}`
      );
    }

    const result = await response.json();

    if (result.ok !== true) {
      throw new Error("Invalid reminder worker response");
    }

    console.log("LifeOS scheduler check successful");
  },

  async fetch() {
    return new Response("Not found", { status: 404 });
  },
};
