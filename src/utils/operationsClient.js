import { authenticatedRequest } from "./accessClient";

export const operation = (action, input) => authenticatedRequest("/api/operations", action, input);
export const deleteProgramSafely = (programId) => operation("deleteProgram", { programId });
