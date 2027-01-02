/** Whether the browser says it is on a system with no app of its own: a Mac, Linux, an iPhone or an iPad. There the version in the browser is the one to use. @param {string} agent */
export const hasNoApp = (agent) => !/Windows|Android/i.test(agent)
