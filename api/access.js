import { authenticated } from "../server/handler.js";
import { runAccess } from "../server/access.js";

export default authenticated(runAccess);
