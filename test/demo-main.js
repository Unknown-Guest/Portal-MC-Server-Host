require('./fixtures').mockFetch();
require('./fixtures').fakeJava(process.env.PORTAL_HOST_DATA);
require('../src/core/upnp').open = async (port) => ({ address: `203.0.113.7:${port}`, close: async () => {} });
require('../src/main.js');
