import { layout } from "./layout";
self.onmessage = (event) => self.postMessage(layout(event.data));
