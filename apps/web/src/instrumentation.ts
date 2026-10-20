export async function register()
{
  if (process.env.NEXT_RUNTIME === "nodejs" && process.env.SHL_DEMO_MODE === "1")
  {
    const { installDemoBackend } = await import("./lib/demo-backend");
    installDemoBackend();
    return;
  }
  if (process.env.NEXT_RUNTIME === "nodejs" && process.env.SHL_API_GATEWAY_KEY)
  {
    const { installApiGatewayKey } = await import("./lib/api-gateway");
    installApiGatewayKey();
  }
}
