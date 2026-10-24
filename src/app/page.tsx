import { connection } from "next/server";
import { Workspace } from "@/components/Workspace";
import { baseUrl } from "@/shared/server";

export default async function Home() {
  // The public origin comes from the environment at request time, not at build time.
  await connection();
  return <Workspace shareOrigin={baseUrl()} />;
}
