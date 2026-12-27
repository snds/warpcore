import { WorkPulls } from "@warpcore/contracts/pulls";
import { apiRequest } from "./api";

/** The pull requests that work here opened, and where each stands. */
export const readPulls = () => apiRequest(WorkPulls, "/pulls").then((it) => it.pulls);
