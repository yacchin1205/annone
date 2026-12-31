# annone Server

A service that lets an AI agent in a chat show a file to the person for review, and that passes handwriting between the [annone Viewer](../viewer/README.md) and a tablet.

It runs at [annone.opeco.link](https://annone.opeco.link/). How that service handles information is described in its [Privacy Policy](../PRIVACY.md).

The Server has two components:

| Component | For | What it does |
|---|---|---|
| MCP Apps | Chats | Takes a file from an agent, shows it to the person in the chat with the Viewer, and gives the agent the finished review |
| Review tool | Applications that use the Viewer | Passes a picture of a part of the file to the person's tablet and the picture with their handwriting back. It cannot read the pictures |

## Using it in a chat

Add the MCP server `https://annone.opeco.link/mcp` to the chat application. It has been used with ChatGPT.

The server provides one tool, `show_file_for_review`. The agent calls it with a file made or uploaded in the conversation, and the chat shows the file in the annone viewer:

1. The person points at places in the file and comments on them, or writes on the file by hand on another device.
2. The person chooses **Finish review**.
3. The review is posted into the conversation as a message for the agent: the comments with their locations, and the handwriting as images.

### Files

- Text, Markdown, images, PDF, video, audio, Jupyter notebooks and 3D models (STL). The kind is determined from the file name.
- Up to 100 MB.
- The chat application gives the file to the Server as an `https` URL. The Server downloads it and serves it to the viewer for one hour.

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
