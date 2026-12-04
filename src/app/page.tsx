import type { Metadata } from "next";
import { connection } from "next/server";
import { Workspace } from "@/components/Workspace";
import { publicOrigin } from "@/shared/server";
import { SITE_DESCRIPTION, SITE_NAME, SITE_OPEN_GRAPH } from "./site-metadata";

export const metadata: Metadata = {
  alternates: { canonical: "/" },
  openGraph: { ...SITE_OPEN_GRAPH, url: "/" },
  twitter: { card: "summary", title: SITE_NAME, description: SITE_DESCRIPTION },
};

export default async function Home() {
  // The public origin comes from the environment at request time, not at build time.
  await connection();
  return <Workspace shareOrigin={publicOrigin()} />;
}
