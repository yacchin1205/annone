// The chat's part, for the tests: a frame of the width a conversation
// gives a view, which takes the height the view asks for, loads the view's
// page from where the test says, hands it the result of the tool, and keeps
// what the view sends.
import { AppBridge, PostMessageTransport } from '@modelcontextprotocol/ext-apps/app-bridge';

window.chat = async ({ width, page, result, viewState }) => {
  const frame = document.createElement('iframe');
  frame.style.cssText = `display:block;border:0;width:${width}px;height:0`;
  document.body.append(frame);
  const said = { messages: [], states: [], sizes: [], links: [] };
  const bridge = new AppBridge(null, { name: 'test-chat', version: '0' }, { viewState: { maxBytes: 65536 } }, { hostContext: { viewState: viewState ?? null, displayMode: 'inline', availableDisplayModes: ['inline', 'fullscreen'] } });
  bridge.onsizechange = (size) => {
    said.sizes.push(size);
    if (size.height !== undefined) frame.style.height = size.height + 'px';
  };
  bridge.onmessage = async (message) => { said.messages.push(message); return {}; };
  // Asked for more room, the chat gives the view a frame of a height of
  // its own choosing, and says how the view is now displayed.
  const inline = () => frame.style.height;
  let before = '';
  bridge.onrequestdisplaymode = async ({ mode }) => {
    if (mode === 'fullscreen') before = inline();
    frame.style.height = mode === 'fullscreen' ? '900px' : before;
    bridge.setHostContext({ displayMode: mode, availableDisplayModes: ['inline', 'fullscreen'] });
    return { mode };
  };
  bridge.onsetviewstate = async ({ state }) => { said.states.push(state); return {}; };
  bridge.onopenlink = async ({ url }) => { said.links.push(url); return {}; };
  bridge.oninitialized = () => bridge.sendToolResult(result);
  // The chat listens before the view is loaded: the view speaks first.
  await bridge.connect(new PostMessageTransport(frame.contentWindow, frame.contentWindow));
  frame.src = page;
  window.said = said;
};
