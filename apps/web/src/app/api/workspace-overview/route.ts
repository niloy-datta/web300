import { NextResponse } from "next/server";
import { nullBody } from "@/lib/relay";
import { sessionAuthorization } from "@/lib/session";

export async function GET(request: Request)
{
  const authorization=await sessionAuthorization();
  if(!authorization)return NextResponse.json({error:"Unauthorized"},{status:401});
  if(!process.env.API_INTERNAL_URL)
    return NextResponse.json({error:"Internal API not configured"},{status:503});
  try
  {
    const upstream=await fetch(process.env.API_INTERNAL_URL+"/api/workspace/overview?scope="+encodeURIComponent(new URL(request.url).searchParams.get("scope")||"personal"),{
      method:"GET",headers:{authorization,accept:"application/json"},
      cache:"no-store",signal:AbortSignal.timeout(15000)
    });
    return nullBody(upstream) ?? new NextResponse(await upstream.text(),{
      status:upstream.status,headers:{"content-type":"application/json","cache-control":"no-store"}
    });
  }catch
  {
    return NextResponse.json({error:"Service unavailable"},{status:503});
  }
}
