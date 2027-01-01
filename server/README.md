# annone Server

[日本語](README.ja.md)

annone lets an AI agent in a chat show you a file for review. You point at places in the file and leave comments, or write on it by hand on a tablet, and the agent reads them when you finish the review.

The name is *ano ne* (あのね), what you say in Japanese before you tell someone something, "hey, about this…", and it begins like *annotate*: a reviewer points at a place in a file and says what is on their mind.

<a href="https://youtu.be/BeC80-HCApY"><img src="demo.jpg" alt="Demo video: commenting on an image, writing on it by hand on a tablet, and the agent revising it" width="50%"></a>

## Adding annone to ChatGPT

annone is added to ChatGPT as a custom MCP server.

1. In ChatGPT on the web, go to **Plugins**.
2. Select the plus button, then select **Add custom MCP server**.
3. Enter a name, for example `annone`.
4. Under **Connection**, enter `https://annone.opeco.link/mcp`. annone needs no authentication.
5. Read the risk warning and select **I understand and want to continue**.
6. Select **Create as a plugin**, then install the plugin.

Which plans can add a custom MCP server, and what the screens are called now, is described by OpenAI: [Connecting custom MCP servers in ChatGPT](https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt).

## Reviewing a file

1. In a conversation, type `@`, select annone, and ask the agent to show you a file it made or you uploaded.
2. The chat shows the file in the annone viewer. Point at places in the file and comment on them, or choose **Write by hand** to write on it on a tablet.
3. Choose **Finish review**. The comments with their locations, and the handwriting as images, are posted into the conversation for the agent.

annone shows text, Markdown, images, PDF, video, audio, Jupyter notebooks and 3D models (STL), up to 100 MB. The kind is determined from the file name.

The chat gives the file to annone, which stores it for one hour to show it. What you write by hand passes through annone encrypted. See the [Privacy Policy](../PRIVACY.md). annone is open source: [github.com/yacchin1205/annone](https://github.com/yacchin1205/annone).

## For developers

The Server, which runs at [annone.opeco.link](https://annone.opeco.link/), has two components:

| Component | For | What it does |
|---|---|---|
| MCP Apps | Chats | Takes a file from an agent, shows it to the person in the chat with the [annone Viewer](../viewer/README.md), and gives the agent the finished review |
| Review tool | Applications that use the Viewer | Passes a picture of a part of the file to the person's tablet and the picture with their handwriting back. It cannot read the pictures |

The MCP server is `https://annone.opeco.link/mcp`. It provides one tool, `show_file_for_review`, which the agent calls with a file made or uploaded in the conversation. The chat application gives the file to the Server as an `https` URL; the Server downloads it and serves it to the viewer for one hour.

## Using the review tool from an application

An application that embeds the Viewer enables handwriting by naming this service:

```js
Viewer.reviewTool = 'https://annone.opeco.link/';
```

See [Writing by hand](../viewer/README.md#writing-by-hand) in the Viewer's README. The application does not call the review tool itself.

## Running your own

The Server is a Cloudflare Worker with an R2 bucket.

1. In [`wrangler.jsonc`](wrangler.jsonc), replace the route `annone.opeco.link` and the bucket `annone-files` with your own.
2. Install at the root of the repository, then build and deploy from this directory:

   ```sh
   npm ci
   cd server
   npm run build
   npx wrangler deploy
   ```

The Worker deletes stored files after one hour with a scheduled task that runs every five minutes. If you operate a service from this code, you determine and publish your own data handling practices: [`PRIVACY.md`](../PRIVACY.md) describes `annone.opeco.link` only.

## Development

At the root of the repository:

```sh
npm ci
ANNONE_TEST_CHROME=/path/to/chrome npm test
```

This tests the Viewer and the Server. The Server's tests run the real Worker locally and drive a browser as the person and the chat would. `ANNONE_TEST_FILMS=<directory>` records them as a video.

The design is documented as models in [`docs/model/`](../docs/model/):

- [`architecture.svg`](../docs/model/architecture.svg): the parts of annone and what each is responsible for.
- [`server/usecase.svg`](../docs/model/server/usecase.svg): who can do what with the Server.
- `server/data.html`: every piece of data the Server stores. Open it in a browser.

## License

MIT
