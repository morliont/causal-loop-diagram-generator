import { createMemoryRepo } from "./repo";
import { describeRepo } from "./repoContract";

describeRepo("memory repo", (opts) => createMemoryRepo(opts));
