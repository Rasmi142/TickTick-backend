const serverModule = require('../dist/server');
const app = serverModule.default || serverModule;

module.exports = app;
