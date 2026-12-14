# cdpfleet piece for Activepieces

Opens web pages in real browsers from an [Activepieces](https://www.activepieces.com) flow: read a page, save a screenshot or PDF, compare a page across countries, check it for problems, and start a flow when a page changes.

## Install

In Activepieces, open **Settings → My Pieces → Install Piece**, choose npm and enter `@cdpfleet/piece-cdpfleet`.

Then connect it with an API key from your [cdpfleet dashboard](https://cdpfleet.com/app). The **Page Changed** trigger needs a paid cdpfleet plan.

## Build

The piece builds inside the Activepieces repository: copy this folder to `packages/pieces/community/cdpfleet`, then run `npm run pieces -- bundle packages/pieces/community/cdpfleet` there. The package is written to its `dist` folder.
