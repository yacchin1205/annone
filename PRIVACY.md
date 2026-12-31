# annone Privacy Policy

## 1. About this policy

- **Operator:** Satoshi Yazawa (GitHub: [yacchin1205](https://github.com/yacchin1205)).
- **Scope:** The annone service at `annone.opeco.link`. It shows a file to a reviewer inside a chat application, and it passes pictures between a viewer and another device of the reviewer's, for writing on the file by hand.
- **Effective date:** December 31, 2026.

annone lets an AI agent in a chat application show a file to you for review. You point at places in the file and leave comments, and the agent receives them when you finish the review. You can also write on the file by hand on another device, such as a tablet with a pen. There are no user accounts, and the service does not ask for your name or email address. The service does not use cookies, advertising, or analytics.

The `annone` library published on npm runs inside the application that embeds it. It sends nothing to `annone.opeco.link`, with one exception: when the application has enabled writing by hand and named `annone.opeco.link` for it, the pictures pass through this service as described in Section 2. Apart from that, an application that uses the library, or a third party that operates a service from this source code, determines its own data handling practices.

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
- **Handling:** They are not sent to annone. The chat application keeps them together with the viewer, and the finished review is posted into the conversation as a message for the agent. What you write by hand on another device is the exception described next.

### Pictures written on by hand on another device

This applies in a chat application and in any other application that uses the annone viewer with `annone.opeco.link` for writing by hand.

- **Information:** When you choose to write on the file by hand: a picture of a part of the file as the viewer shows it, and that picture with what you wrote on it. The part is the whole image, the page of a PDF that you are at, the frame a video is stopped at, or about a page of a text or a notebook from where the viewer shows it, which can be more than fits in the viewer's window. For pairing the viewer with your other device: the device's public key, and digests of the secrets by which annone tells the two from anyone else.
- **Purpose:** Passing the picture from the viewer to your other device and back.
- **Handling:** The viewer shows a QR code that your other device reads. The picture is sent only after you confirm in the viewer that the device that read the code is yours. The pictures are encrypted in the viewer and on your other device before they are sent. annone stores only the encrypted form and holds no key to it. The keys exist only in the two pages while they are open. One picture passes each way. What the application does with the returned picture is up to the application: in a chat application, the viewer holds it until you finish the review and then posts it into the conversation with the review.

### Operational logs

- **Information:** For each request other than those for the service's static pages and for PDF.js: the access time, the request URL, the request headers, properties of the connection that Cloudflare derives from the request, the processing result, and error details. A request URL for a stored file contains the identifier of that file, and one for writing by hand contains the identifier of that pairing. Request headers can include the source IP address and the browser's user agent. Requests from your other device are logged in the same way.
- **Purpose:** Monitoring the service and investigating problems.
- **Handling:** Recorded with Cloudflare Workers Logs. Request bodies and file contents are not logged. We do not export these logs to other services.

## 3. Third-party services

### Service providers

| Provider | Purpose and information handled |
| --- | --- |
| Cloudflare | Hosting, file storage, and operational logs. Cloudflare handles the stored files, the encrypted pictures and the log information described in Section 2, including connection information such as source IP addresses. |

### The chat application

annone is used from within a chat application, such as ChatGPT. The chat application provides the file to annone, receives the file's name and its address at annone, keeps your comments with the viewer, and receives the finished review, with any pictures you wrote on by hand, as part of the conversation. Its use, retention, and deletion of that information are governed by its provider's policies.

## 4. Retention and deletion

| Information | Storage location | Retention and deletion |
| --- | --- | --- |
| Files shown for review | Cloudflare R2 | Each stored copy is served for one hour after it is stored, then deleted by a task that runs every five minutes. |
| Encrypted pictures written on by hand | Cloudflare R2 | Deleted when the receiving side takes them, or when the viewer ends the pairing. A picture that is not taken is no longer handed over after five minutes and is deleted by the same task, within ten minutes of being stored. |
| Pairing of the viewer and the other device | Cloudflare R2 | Deleted when the viewer ends it: when what you wrote has come back, or when you leave writing by hand. If the viewer is closed without ending it, deleted by the same task one hour after the pairing last changed. |
| Operational logs | Cloudflare Workers Logs | Retained for up to 7 days after each log entry is recorded. |

We do not keep backups of stored files.

## 5. Contact and changes to this policy

- **Contact:** For questions about this policy or how information is handled, open an issue at [github.com/yacchin1205/annone/issues](https://github.com/yacchin1205/annone/issues). Issues are public: do not include personal or confidential information.
- **Changes:** If our data handling practices change, we will update this page and state the revision date and what changed.

## 6. Revisions

- **December 31, 2026:** Added writing on the file by hand on another device.
