# For agents working on annone

## Begin from what it is to be

What annone is to do is said before it is built: in the models below, then in tests, which say what, and only then in code. What is there already is material and never the measure: the code as it stands, the viewer of IsoTTY that annone's came from, the screen as it looks today, the first way that came to mind.

An agent leans the other way, and that is where slop comes from. Whether a change gives the same as before can be checked without knowing what it should give; so that is what gets checked, what was wrong is carried over faithfully, and more is piled on top of it.

What annone is to be is not found anywhere: not in the code, not in what another project did, not in a model here, which records what was once thought out, and not in the human's last remark. It is thought out, from what annone is for and who is to do what with it, by asking of each thing who knows it and whose it is to decide. Looking into what is here tells what is, and never what should be.

Thinking needs its means. Where the problem is of a kind others have solved, how a library meets the application that uses it, how a test stands at an interface, how a diagram says a relation, learn first how it is solved, from those who wrote it down, for why they do it so and not for the shape of their code. Two ways made up on the spot, or not knowing which of them is better, is the sign that this was skipped. So is a word made up for a thing the field has a name for: say dependency, signal, option, as the field does. And a remark of the human's on one point says the thought has left what annone is for: go back to that, and do not mend the point alone.

* A change is checked against what annone is to do, not against what it did before. Where no model and no test says what that is, saying it is the first thing to do, and to agree with the human.
* Moving code is not exempt: a port, a split of a file, a rename. Before something is moved, ask what its job is and whether it is done well where it is.
* Where two places do one job differently, the job was written twice and the structure is at fault. Say so, and write it once. It is not a behaviour to keep, and not a side effect of the change to list.
* The name of a file or a directory says its job. Where no name can be found that does, and `kinds`, `formats`, `parts` or `utils` is what comes to mind, the job is not settled: settle it first.

## The agreed models

The models in `docs/model/` say what the human and the agents agreed annone is. Read them before you design a change. A change is first said as a change of a model, and agreed there; what the code is to do follows from that, not the other way round.

* `architecture.svg`: what annone is made of, the Viewer and the Server, and what each answers for.
* `viewer/usecase.svg`: who can do what with the Viewer.
* `viewer/interface.svg`: the Viewer's interface, a UML class diagram.
* `server/usecase.svg`: who can do what with the Server.
* `server/data.html`, to open in a browser: every piece of data the Server keeps and reads back, with where it is kept, its fields, and how the pieces relate.

What follows from these models may be done. What does not follow from them is not put into `main`, a release or the documents until the human has agreed to the change of the model it needs: say what the model lacks, and propose that change. Trying something out, a prototype or an investigation, is not held back by this.

## Keeping them true

* A change that adds, removes or changes data the Server keeps changes `server/data.html` in the same change. The model is the JSON in the page's `data` script element and is edited there; nothing generates it. Open the page to see that it still shows.
* `server/data.html` holds what is kept and read back, and nothing else: no behaviour, no path of a request, nothing held only in memory, however useful it seems to say there. What is kept to run the service and not to do what annone does, the log Cloudflare keeps of the server's requests, is not in it either.
* A use case diagram says who can do what, and nothing else: a kind of file, a chat or a way of pointing at a place gets no ellipse of its own. The SVG file is the diagram and is edited by hand; nothing generates it.
* The architecture diagram says what annone is made of and what each part answers for, and nothing else: no file of the code, no way a thing is done. It too is edited by hand.
* The interface diagram says what passes between the Viewer and an application, in UML as its specification defines it, and nothing else: not how the page looks, not how either side does its part, nothing that the diagram's own operations and types say already. A change of what the Viewer takes, sends or defines changes it in the same change. It too is edited by hand.
* A model is changed when what annone is to be was decided, not because the code changed.
* Where you find the code and a model apart, tell the human; do not quietly bend one to the other.

## Tests

* An end-to-end test follows from a use case, not from the code. It takes the part of those who use the system, the actors of its use case diagram, and reaches the system through its interfaces to them alone: what one of them does at one interface is looked for at the other. On a screen that is what a human sees and does, not the ids and classes the page is made of; and no test is satisfied by a state inside the system.
* What makes a test end-to-end is what is real from where to where, not that it drives a browser. Everything inside the system is the real thing, built as it is deployed. Only what is outside it has a stand-in: another party, another service.
* A unit test follows from the code, and has its use there: it holds a part to what its comment says of it, as the test of a file's extension does. It is not scripture. Nothing is: a test that passes says the code does what the test says, and what annone is to do is what was agreed with the human.
* A test whose failure would be shrugged off is not written.
* A run of the end-to-end tests is shown to the human as a film, one for a system, with what each test says as a caption: `ANNONE_TEST_FILMS=<directory>` makes them.

## Trying it in a chat

* The tests have a frame that plays a chat's part. Look at the page in it, with your own eyes, before the page is put before the human.
* A chat goes on showing the page it read when its connection to annone was last refreshed, also for a file shown anew. After a new page is on the server, the human refreshes the connection in the chat's settings.
* When the human sees what you do not, ask first that they refresh and show the file again.
