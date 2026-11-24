/** Explicit rollout switch; read at call time so disabling stops subsequent work. */
export const cmoEnabled = () => process.env.CMO_ENABLED === 'true';
