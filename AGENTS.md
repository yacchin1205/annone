# For agents working on annone

## Begin from what it is to be

What annone is to do is said before it is built: in the models below, then in tests, which say what, and only then in code. What is there already is material and never the measure: the code as it stands, the viewer of IsoTTY that annone's came from, the screen as it looks today, the first way that came to mind.

An agent leans the other way, and that is where slop comes from. Whether a change gives the same as before can be checked without knowing what it should give; so that is what gets checked, what was wrong is carried over faithfully, and more is piled on top of it.

* A change is checked against what annone is to do, not against what it did before. Where no model and no test says what that is, saying it is the first thing to do, and to agree with the human.
* Moving code is not exempt: a port, a split of a file, a rename. Before something is moved, ask what its job is and whether it is done well where it is.
* Where two places do one job differently, the job was written twice and the structure is at fault. Say so, and write it once. It is not a behaviour to keep, and not a side effect of the change to list.
* The name of a file or a directory says its job. Where no name can be found that does, and `kinds`, `formats`, `parts` or `utils` is what comes to mind, the job is not settled: settle it first.

## The agreed models

The models in `docs/model/` say what the human and the agents agreed annone is. Read them before you design a change. A change is first said as a change of a model, and agreed there; what the code is to do follows from that, not the other way round.

* `architecture.svg`: what annone is made of, the Viewer and the Server, and what each answers for.
* `viewer/usecase.svg`: who can do what with the Viewer.
* `server/usecase.svg`: who can do what with the Server.
* `server/data.html`, to open in a browser: every piece of data the Server keeps and reads back, with where it is kept, its fields, and how the pieces relate.

The Viewer is a library: annone's Server uses it, and so can an application of its own, such as IsoTTY. What can be done with it is the Viewer's to say; which of that the human may do is for the application that uses it, and the Server lets them do less than the Viewer can. The Viewer keeps nothing, so it has no data model: the Server's holds what the Server keeps.

What follows from these models may be done. What does not follow from them is not put into `main`, a release or the documents until the human has agreed to the change of the model it needs: say what the model lacks, and propose that change. Trying something out, a prototype or an investigation, is not held back by this.

## Keeping them true

* A change that adds, removes or changes data the Server keeps changes `server/data.html` in the same change. The model is the JSON in the page's `data` script element and is edited there; nothing generates it. Open the page to see that it still shows.
* `server/data.html` holds what is kept and read back, and nothing else: no behaviour, no path of a request, nothing held only in memory, however useful it seems to say there. What is kept to run the service and not to do what annone does, the log Cloudflare keeps of the server's requests, is not in it either.
* A use case diagram says who can do what, and nothing else: a kind of file, a chat or a way of pointing at a place gets no ellipse of its own. The SVG file is the diagram and is edited by hand; nothing generates it.
* The architecture diagram says what annone is made of and what each part answers for, and nothing else: no file of the code, no way a thing is done. It too is edited by hand.
* A model is changed when what annone is to be was decided, not because the code changed.
* Where you find the code and a model apart, tell the human; do not quietly bend one to the other.

## The parts and their jobs

The Viewer is `viewer/`. The Server is `server/`: an application that uses the Viewer, as another would.

* `viewer/classify.js` tells what kind of file a file is.
* `viewer/renderers/`, a file per kind of file, shows such a file: it makes the page of it and, since only what made a page knows what is on it, says where on the page the human pointed, marks a place a comment is on, and goes back to a place. One renderer uses another where a file holds what the other shows: a notebook's cell is a text or a Markdown page, and a PDF's page is pointed at as an image is.
* `viewer/where.js` says a place in words: for the human, who sees the page, and for a reader who has only text. It needs no page.
* `viewer/comments.js` is the comments beside the file: the list, writing one, changing and removing one, and the end of a review. It knows no kind of file and does not look into a place: it takes one from the renderer, keeps it, and hands it back to the renderer and to `where.js`.
* `viewer/said.js` is a review as text, for an agent to read.
* `server/app/` is a review in a chat, made with the Viewer: the page a chat is handed, how high it is, how a review is finished and kept. `server/worker.js` hands a chat that page, takes the file in and serves it, under the types `server/served.js` says.

The Server uses the Viewer through `viewer/index.js` alone, as any application would. How a file is fetched, kept and served is the Server's, and is not written in `viewer/`.

A renderer tells the comments that the human pointed at a place, which place a comment is on while none is pointed at, and that its page is ready to be marked; the comments ask a renderer to mark a place and to go back to one. Nothing else passes between them.

## Trying it in a chat

* The tests have a frame that plays a chat's part. Look at the page in it, with your own eyes, before the page is put before the human.
* A chat goes on showing the page it read when its connection to annone was last refreshed, also for a file shown anew. After a new page is on the server, the human refreshes the connection in the chat's settings.
* When the human sees what you do not, ask first that they refresh and show the file again.
