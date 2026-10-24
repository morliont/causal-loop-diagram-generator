import { connection } from "next/server";
import { Workspace } from "@/components/Workspace";
import { baseUrl } from "@/shared/server";

/** The public origin, or undefined when it is not configured: the plain site works without. */
function publicOrigin(): string | undefined {
  try {
    return baseUrl();
  } catch {
    return undefined;
  }
}

export default async function Home() {
  // The public origin comes from the environment at request time, not at build time.
  await connection();
  return <Workspace shareOrigin={publicOrigin()} />;
}
