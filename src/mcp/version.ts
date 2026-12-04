import pkg from "../../package.json";

/**
 * The version the MCP runtime reports: `serverInfo.version` in the `initialize` handshake, and
 * `appInfo.version` in the in-chat view's `ui/initialize`.
 *
 * Single source: package.json. server.json — the manifest published to the MCP registry — is a
 * separate file by protocol, so `version.test.ts` fails when the two disagree; bump both together.
 */
export const SERVER_VERSION: string = pkg.version;
