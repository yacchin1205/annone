# annone Privacy Policy

## 1. About this policy

- **Operator:** Satoshi Yazawa (GitHub: [yacchin1205](https://github.com/yacchin1205)).
- **Scope:** The annone service at `annone.opeco.link`, which shows a file to a reviewer inside a chat application.
- **Effective date:** December 31, 2026.

annone lets an AI agent in a chat application show a file to you for review. You point at places in the file and leave comments, and the agent receives them when you finish the review. There are no user accounts, and the service does not ask for your name or email address. The service does not use cookies, advertising, or analytics.

This policy does not cover the `annone` library published on npm. The library runs inside the application that embeds it and sends nothing to `annone.opeco.link`. An application that uses the library, or a third party that operates a service from this source code, determines its own data handling practices.

## 2. Information we handle and why

### Files shown for review

- **Information:** The content of a file that an agent shows for review.
- **Purpose:** Displaying the file in the viewer.
- **Handling:** When an agent asks annone to show a file, the service downloads it from the address the chat application provides and stores it. While the file is stored, the service sends it in response to a request that names the file's identifier and states the origin of the annone viewer in the chat application. A web browser makes such a request only from that viewer; the service does not otherwise check who is asking. The identifier is given to the chat application, and it appears in the operational logs. A file may be up to 100 MB. The file name is not stored with the file.

### Identifiers sent by the chat application

- **Information:** Identifiers that the chat application assigns to you and to the conversation, which can accompany a request to show a file.
- **Purpose:** None.
- **Handling:** annone does not use them. They are not stored, except in the operational logs if the chat application sends them in request headers.

### Comments and reviews

- **Information:** Your comments, the places they refer to, and the finished review.
- **Purpose:** None.
- **Handling:** They are not sent to annone. The chat application keeps them together with the viewer, and the finished review is posted into the conversation as a message for the agent.

### Operational logs

- **Information:** For each request other than those for the service's static pages and for PDF.js: the access time, the request URL, the request headers, properties of the connection that Cloudflare derives from the request, the processing result, and error details. A request URL for a stored file contains the identifier of that file. Request headers can include the source IP address and the browser's user agent.
- **Purpose:** Monitoring the service and investigating problems.
- **Handling:** Recorded with Cloudflare Workers Logs. Request bodies and file contents are not logged. We do not export these logs to other services.

## 3. Third-party services

### Service providers

| Provider | Purpose and information handled |
| --- | --- |
| Cloudflare | Hosting, file storage, and operational logs. Cloudflare handles the stored files and the log information described in Section 2, including connection information such as source IP addresses. |

### The chat application

annone is used from within a chat application, such as ChatGPT. The chat application provides the file to annone, receives the file's name and its address at annone, keeps your comments with the viewer, and receives the finished review as part of the conversation. Its use, retention, and deletion of that information are governed by its provider's policies.

## 4. Retention and deletion

| Information | Storage location | Retention and deletion |
| --- | --- | --- |
| Files shown for review | Cloudflare R2 | Each stored copy is served for one hour after it is stored, then deleted by a task that runs every five minutes. |
| Operational logs | Cloudflare Workers Logs | Retained for up to 7 days after each log entry is recorded. |

We do not keep backups of stored files.

## 5. Contact and changes to this policy

- **Contact:** For questions about this policy or how information is handled, open an issue at [github.com/yacchin1205/annone/issues](https://github.com/yacchin1205/annone/issues). Issues are public: do not include personal or confidential information.
- **Changes:** If our data handling practices change, we will update this page and state the revision date and what changed.
