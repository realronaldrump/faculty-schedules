import { authenticated } from "../server/handler.js";
import { operate } from "../server/operations.js";

export default authenticated(({ db, actor, input }) => operate(db, actor, input), 16384);
