// server/globalTest.js
//
// The "Global" test: M-Lab first; if M-Lab fails or rate-limits, fall back to
// overseas Ookla servers (never Bangladesh). Used ONLY for the global test.
// The Local test (localSpeedtest.js) does not import this file.

const { runMLabTest } = require('./mlabSpeedtest');
const { runOverseasOoklaTest } = require('./overseasOokla');

async function runGlobalTest(recentMachines) {
  const problems = [];
  try {
    return await runMLabTest(recentMachines);
  } catch (e) {
    problems.push(`M-Lab: ${e.message}`);
    console.warn(`[global test] M-Lab failed, trying overseas Ookla servers - ${e.message}`);
  }
  try {
    return await runOverseasOoklaTest();
  } catch (e) {
    problems.push(`Overseas Ookla: ${e.message}`);
  }
  throw new Error(problems.join(' | '));
}

module.exports = { runGlobalTest };
