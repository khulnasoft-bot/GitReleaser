import { after } from 'node:test';
import { MockServer, FetchMocker } from 'mentoss';

// Node <=20's bundled undici leaks a MessagePort every time a fetch Request
// with a streaming body is cloned, which mentoss does for every intercepted
// request. The leaked ports keep the test process alive after the tests have
// finished, so unref them once the suite is done.
after(() => {
  for (const handle of process._getActiveHandles()) {
    if (handle?.constructor?.name === 'MessagePort') handle.unref();
  }
});

export const mockFetch = baseUrls => {
  const servers = [baseUrls].flat().map(url => new MockServer(url));

  const mocker = new FetchMocker({
    servers
  });

  return [mocker, ...servers];
};
