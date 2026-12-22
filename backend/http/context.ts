import type { dictionary } from "../features/dictionaries/service.js";
import type { Env, User } from "../types.js";

export type ApiEnv = {
  Bindings: Env;
  // Dictionary routes run after scopeDictionary. Protected routes set user in session middleware.
  Variables: {
    dictionary: Awaited<ReturnType<typeof dictionary>>;
    user: User;
  };
};
