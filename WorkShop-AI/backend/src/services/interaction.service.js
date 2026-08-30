const { serverConfig } = require('../config/env');
const supportRepository = require('../repositories/support.repository');

async function recordInteraction(interaction) {
  try {
    await supportRepository.createInteraction(interaction);
    return true;
  } catch (error) {
    if (serverConfig.nodeEnv !== 'test') {
      console.error('Non-critical interaction logging failed', error);
    }
    return false;
  }
}

module.exports = { recordInteraction };
