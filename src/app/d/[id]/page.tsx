import type { Metadata } from "next";
import { connection } from "next/server";
import { Workspace } from "@/components/Workspace";
import { SHARED_ID } from "@/shared/record";
import { getRepo, publicOrigin } from "@/shared/server";
import { sharedDiagramMetadata, unavailableSharedMetadata } from "./share-metadata";

/**
 * The link preview comes from the stored diagram itself: its title, and a summary of the
 * variables and loops the page renders. A missing or unreadable diagram keeps the site
 * defaults rather than claiming a title the page will not show.
 */
export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  if (!SHARED_ID.test(id)) return unavailableSharedMetadata(id);
  try {
    const record = await getRepo().get(id);
    return record ? sharedDiagramMetadata(id, record.diagram) : unavailableSharedMetadata(id);
  } catch (e) {
    console.error("share metadata: storage failure:", e instanceof Error ? e.name : "error");
    return unavailableSharedMetadata(id);
  }
}

/** Spec §6.1: opens a shared diagram by its link. */
export default async function SharedDiagram({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  await connection();
  return <Workspace sharedId={id} shareOrigin={publicOrigin()} />;
}
