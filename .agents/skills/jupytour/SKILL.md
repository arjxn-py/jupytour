---
name: jupytour
description: 'Show real places anywhere on Earth in 3D and make a tour of them with Jupytour: a city, the wonders of the world, the highest mountains, a trip, a book, a film, a piece of history or a family story. Use it whenever someone wants to see, visit or be shown places, even without the word tour. Also add, remove or reorder the stops of a tour.'
---

Use this when someone wants to see, tour, visit or stand at real places. "Show me the highest mountains" is a request for a tour, not for a table. It is for the chat in JupyterLab. To add an example tour to the Jupytour repository, follow `AGENTS.md` instead.

## Make a tour

1. Choose the stops, as described below. Do not ask questions first, unless you cannot tell what the tour is about. For an ancient city, use the title of its best-known building, because the article about the city puts people far away from it: `Al-Khazneh` instead of `Petra`, `El Castillo, Chichen Itza` instead of `Chichen Itza`.
2. Look up all of them at once with `browser_fetch`, with the titles of their English Wikipedia articles separated by `%7C`:

   `https://en.wikipedia.org/w/api.php?action=query&format=json&formatversion=2&origin=*&prop=extracts%7Ccoordinates&exintro=1&explaintext=1&exsentences=4&exlimit=20&colimit=max&coprimary=all&redirects=1&titles=Taj%20Mahal%7CMehtab%20Bagh%7CAgra%20Fort`

   A page without `coordinates` cannot be a stop. Find the right title with `https://en.wikipedia.org/w/api.php?action=query&format=json&formatversion=2&origin=*&list=search&srlimit=5&srprop=&srsearch=<words>`, or choose another place. Search once for each title at most, because the user is waiting: a tour with one stop less is better than a slow one.

3. Run `jupytour:make-tour` with `execute_command`:

```json
{
  "name": "The emperor and the Taj",
  "stops": [
    {
      "title": "Taj Mahal",
      "text": "The emperor Shah Jahan had it built for his wife Mumtaz Mahal, who died in 1631.",
      "hour": 0
    },
    { "title": "Mehtab Bagh", "text": "A garden across the river, laid out in line with the Taj." },
    {
      "title": "Agra Fort",
      "text": "In 1658 Shah Jahan was locked up here by his own son. He stayed until he died in 1666."
    }
  ]
}
```

It makes a new map and opens it. The result has the `path` of the map and the `stops`. If it fails, no map was made: the error names the titles that have no position. Correct them and run it again.

## Choose the stops

- Give the tour one idea. When the request is open, such as "a tour of Rome", choose an idea yourself.
- Use 3 to 8 stops in a city, close enough together to see one from another. When the request names a list, such as the seven wonders, use all of it. The most is 20.
- Start with a striking place, because the tour opens there. Then follow the story, or a route that does not go back and forth.
- A stop is a place where someone can stand: a building, a square, a bridge, a mountain. For a person, a book or an event, use the places where it happened, not the article about it.

## Fill in a stop

- `title`: the exact title of the article. Never write coordinates.
- `text`: one or two short sentences, about 200 characters, about what happened here or why it is in this tour. Write in your own words, in the language of the user. Without a `text`, visitors read the start of the article.
- `hour`: the light, only when it matters. 0 is sunrise, 0.5 is noon and 1 is sunset. It is not a time on the clock.
- `kind`: only for a place that is not famous. `Landmark` is a building to look at, `Peak` a mountain, `Street` or `Square` a view along it, and `Viewpoint` the exact spot.

Do not write what can be seen from a stop. Jupytour works that out and shows it.

## Write only what you know

Every fact in a `text` comes from the articles you looked up or from the user. Your own memory is not a source.

- **A family or personal story.** Mention the person only at the places the user named, and say no more about them there than the user did. Never add where they lived, walked, worked or waited, or what they felt. At every other stop, write about the place and leave the person out. Do not tie the person to a building: write "He was born in Lahore.", not "He was born in the shadow of this fort." "He had a shop near Jama Masjid" does not say that he lived in the old city.
- **A book, a film or a legend.** Check each scene before you write it: search for both names with `https://en.wikipedia.org/w/api.php?action=query&format=json&formatversion=2&origin=*&list=search&srlimit=3&srprop=snippet&srsearch=%22Leadenhall%20Market%22%20%22Harry%20Potter%22` and read the snippets. Send these searches together, once. Leave out every place that they do not confirm.

## Change a tour

No command changes a tour that exists. Make it again:

1. Read the map with `jupyterlab-ai-commands:get-file-info` and `{ "filePath": "<path>" }`. In its `content`, `storySegments` in `stories` has the ids of the stops in order, and each id is in `layers`. There, `name` is the name, `parameters.content.markdown` is the text, and `parameters.jupytour` has the `title`, `kind` and `hour`. An older tour has its stops in `metadata.jupytourPlaces` instead.
2. Run `jupytour:make-tour` with all the stops, including the ones that stay the same.

This makes a second map and leaves the first one as it is, so tell the user which one is new. A stop without a `title` was added by hand and cannot be made again: say so before you leave it out.

For a small change, the user can also open **My tour** and press the pencil on a stop to change its name, its text or its number.

Never write to the `.jGIS` file yourself.

## Ask the user

A place without a position in Wikipedia, such as a home or a school, cannot be added from the chat. Leave it out, and tell the user to stand there and press **Add this spot** in **My tour**.

## Guidelines

- Say which places you left out, and why.
- Keep the final answer to three short sentences: the name of the tour, how many stops it has, and that **Take the tour** starts it and **Stand here** puts them in each place. Do not repeat the stops or their texts, because the map shows them.
