<p align="center"><img src="https://raw.githubusercontent.com/arjxn-py/jupytour/main/docs/logo.svg" width="112" alt="Jupytour logo"></p>
<h1 align="center">Jupytour</h1>
<p align="center"><b>Step into the map.</b> Stand anywhere on Earth and look around.</p>
<p align="center">A free, open source extension for <a href="https://jupyter.org">JupyterLab</a> and <a href="https://github.com/geojupyter/jupytergis">JupyterGIS</a>.</p>
<p align="center"><b><a href="https://arjxn-py.github.io/jupytour/lab/index.html?path=agra.jGIS">Try it in your browser</a></b>, nothing to install.</p>

<p align="center"><img src="https://raw.githubusercontent.com/arjxn-py/jupytour/main/docs/hero.webp" width="860" alt="A click on Stand here at Agra Fort opens the view from there. It zooms in on the Taj Mahal, two kilometres away, and the sun is dragged down to sunset"></p>

In 1658 the emperor who built the Taj Mahal was locked up in Agra Fort. What could he see from there? Pick the fort, press **Stand here**, and look: the Taj, 2 km away, across a bend in the river.

Jupytour turns a map into places you can stand in. It knows about 109,000 famous places, and it works out what is really in sight from each one, from the shape of the land and the buildings in the way.

## What you can do

- **Take a tour.** Go anywhere on the map and the famous places around you are listed, with photos and a short text. Press **Tour 40 places**.
- **See the real view.** Stand on a peak, a roof or a street. Drag to look around, scroll to zoom in, walk with W A S D or the arrow keys, and hold Shift to run. The famous places in sight have a name and a distance.
- **Change the light.** Drag the sun from sunrise to sunset. The times are today’s real ones for that place.
- **Make your own tour.** Star places or add any spot, write what visitors should know, and put the stops in order. The tour is saved inside the map file, so you can share it like any other file.
- **Share what you see.** Press the share button to copy a link. It opens your exact view in the online demo, with the same light.
- **Ask for a tour.** Tell the AI in the Jupyter chat what you want to see, and it [makes the tour for you](#ask-for-a-tour).
- **Go together.** People on the same map see each other only when they really could, and can talk or leave notes.

<p align="center"><img src="https://raw.githubusercontent.com/arjxn-py/jupytour/main/docs/tour.webp" width="860" alt="The view from a tower of the Great Wall of China, which runs along the mountains. It is the first of seven stops"></p>

<p align="center"><img src="https://raw.githubusercontent.com/arjxn-py/jupytour/main/docs/sun.webp" width="860" alt="The sun is dragged from dawn to dusk, and the Taj Mahal turns from violet to pink to white and back"></p>

<p align="center"><img src="https://raw.githubusercontent.com/arjxn-py/jupytour/main/docs/together.webp" width="860" alt="From the Arc de Triomphe, User 3 sees User 2 standing on top of the Eiffel Tower and saying hello"></p>

## Why you can’t see Everest from Base Camp

<p align="center"><img src="https://raw.githubusercontent.com/arjxn-py/jupytour/main/docs/how-it-works.svg" width="860" alt="From Base Camp the line to the summit of Everest hits a ridge. From Kala Patthar it is clear."></p>

Jupytour draws a line from your eyes to every place nearby, and checks it against the land, the buildings and the curve of the Earth. This picture is made from the same data, so its heights can differ a little from the official ones. [Try both spots yourself](https://arjxn-py.github.io/jupytour/lab/index.html?path=everest.jGIS).

## Install

You need Python 3.12 or newer.

```bash
pip install jupytour
jupyter lab
```

This installs JupyterLab and JupyterGIS too.

## Use it

1. In the JupyterLab launcher, click **Jupytour**. The map opens in Paris, at the Eiffel Tower.
2. Press **Stand here** and drag to look around. Press Esc to go back to the map.
3. Click a photo or any other spot to stand there too, or press **Tour 40 places**.
4. Click **Paris** at the top left to pick another city or mountain, or to search for a place.
5. A tour has the whole window. Press **Show Jupyter** at the top right to bring back the menus and your files. It stays that way until you press **Hide Jupyter**.

Already have a JupyterGIS map? Open it and press **Jupytour** in its toolbar. Your layers and Jupyter stay as they are.

Seven tours are ready to open in [`examples`](https://github.com/arjxn-py/jupytour/tree/main/examples): [Agra](https://github.com/arjxn-py/jupytour/blob/main/examples/agra.jGIS), [Delhi](https://github.com/arjxn-py/jupytour/blob/main/examples/delhi.jGIS), [Everest](https://github.com/arjxn-py/jupytour/blob/main/examples/everest.jGIS), [Jaipur](https://github.com/arjxn-py/jupytour/blob/main/examples/jaipur.jGIS), [Paris](https://github.com/arjxn-py/jupytour/blob/main/examples/paris.jGIS), [Rio de Janeiro](https://github.com/arjxn-py/jupytour/blob/main/examples/rio.jGIS) and [San Francisco](https://github.com/arjxn-py/jupytour/blob/main/examples/san-francisco.jGIS).

## Ask for a tour

Jupytour can use the AI in the [Jupyter chat](https://github.com/jupyterlab/jupyter-ai-lite):

```bash
pip install "jupytour[chat]"
```

1. Open **Settings → Jupyternaut Settings**, press **Add provider**, and enter the API key of your AI. Without a key, choose OpenRouter and press **Connect with OpenRouter**.
2. Open **Jupyter Chat** in the left sidebar and start a new chat.
3. Write what you want to see:
   - "Make me a tour of the seven wonders of the world."
   - "Show me the places in Harry Potter that are real."
   - "My grandfather was born in Lahore and had a shop near Jama Masjid in Delhi. Make a tour of his life."

<p align="center"><img src="https://raw.githubusercontent.com/arjxn-py/jupytour/main/docs/ask.webp" width="860" alt="Someone writes one sentence in the chat. The AI makes the tour, and it opens at the Great Wall and goes on to the Taj Mahal"></p>

The film skips the wait, which is up to a minute. The AI looks the places up in Wikipedia, writes a short text for each stop and opens the tour. It can make mistakes, so read the texts before you share them.

The [online demo](https://arjxn-py.github.io/jupytour/lab/index.html?path=agra.jGIS) has the chat too: press **Show Jupyter** first.

## Make a tour with Python

In a notebook:

```python
from jupytour import Tour

tour = Tour()
tour.add("Taj Mahal", "Shah Jahan built it for his wife, who died in 1631.", hour=0)
tour.add("Agra Fort", "He was locked up here by his own son, with the Taj in sight.")
tour.add("My school", lat=27.1652, lng=78.0421)
tour
```

The tour opens below the cell, and the stops you add later appear in it. With `tour.sidecar()` it opens beside the notebook.

Any place with a position in the English Wikipedia only needs the title of its article. Everything else needs `lat` and `lng`, so a table of your own places becomes a tour too:

```python
for place in table.itertuples():
    tour.add(place.name, place.story, lat=place.lat, lng=place.lng)
```

- `hour` is the light: 0 is sunrise, 0.5 is noon and 1 is sunset.
- `bearing` is where you look: 0 is north, 90 is east.
- `kind` decides where you stand at your own places. `"Landmark"` puts you in front of the building and `"Peak"` on the top. Without it, you stand on the exact spot. [AGENTS.md](https://github.com/arjxn-py/jupytour/blob/main/AGENTS.md#the-stops) has the other kinds.
- `tour.stops` has all the stops. Assign a new list to remove or reorder them.
- `tour.save("agra.jGIS")` writes a map file. Without it, the tour is gone when the kernel stops.
- `Tour("agra.jGIS")` opens a file and keeps it in sync. Run `await tour.ready()` before you change it.

A `Tour` is also a JupyterGIS [`GISDocument`](https://jupytergis.readthedocs.io/en/latest/user_guide/python_api/index.html), so you can add your own layers to it.

## Good to know

- Buildings come from OpenStreetMap. Where nobody has mapped them, or their height, they are missing or flat.
- Landmarks such as the Taj Mahal and the Eiffel Tower have a [detailed 3D model](https://arjxn-py.github.io/jupytour-models/). The others are simple blocks.
- Trees are not part of the data, so a real view can be more blocked than the one you see here.
- You can stand anywhere between 72° north and 72° south. What is in sight is worked out up to 30 km away.
- The texts about famous places are in English.
- In the browser version you are on your own, and your places are gone when you close the page. Install Jupytour to keep them and to meet other people.

## Where the data comes from

| What | Source |
| --- | --- |
| Famous places | [Wikidata](https://www.wikidata.org), CC0 |
| Texts and photos of places | [Wikipedia](https://en.wikipedia.org), credited on each card |
| Land | [Mapterhorn](https://mapterhorn.com/attribution) |
| Buildings, names and water | [OpenStreetMap](https://www.openstreetmap.org/copyright), through [OpenFreeMap](https://openfreemap.org) |
| Search | [OpenStreetMap](https://www.openstreetmap.org/copyright), through [Nominatim](https://nominatim.org) |
| Satellite photos | [Esri World Imagery](https://www.arcgis.com/home/item.html?id=10df2279f9684e4a9f6a7f08febac2a9), under [Esri’s terms](https://www.esri.com/en-us/legal/terms/full-master-agreement) |
| Landmark models | [Jupytour models](https://github.com/arjxn-py/jupytour-models), most of them from the [3D Model Repository](https://3dmr.eu) |

Photos of places in the pictures on this page: [Taj Mahal](https://commons.wikimedia.org/wiki/File:Taj_Mahal_%28Edited%29.jpeg) by Yann, edited by Jim Carter (CC BY-SA 4.0); [Agra Fort](https://commons.wikimedia.org/wiki/File:Agra_Fort_2.jpg) by Argha1812 (CC BY-SA 3.0); [Tomb of Akbar](https://commons.wikimedia.org/wiki/File:Akbar%27s_Tomb_in_Sikandra_15.jpg) by Darshanavenugopal (CC BY-SA 4.0); [Itmad Ud Daulah](https://commons.wikimedia.org/wiki/File:I%27tim%C4%81d-ud-Daulah,_Agra.jpg) by Muhammad Mahdi Karim (GFDL 1.2); [Moti Masjid](https://commons.wikimedia.org/wiki/File:Moti_Masjid,Agra.jpg) by Darshanadakane (CC BY-SA 3.0); [Tomb of Mariam-uz-Zamani](https://commons.wikimedia.org/wiki/File:Mariam%27s_Tomb,_Sikandra,_Agra.JPG) by Sauravmitra (CC BY-SA 3.0); [Great Wall](https://commons.wikimedia.org/wiki/File:The_Great_Wall_of_China_at_Jinshanling-edit.jpg) by Severin.stalder (CC BY-SA 3.0); [Al-Khazneh](https://commons.wikimedia.org/wiki/File:Al_khazneh.jpg) by Susanahajer (CC BY-SA 3.0); [Colosseum](https://commons.wikimedia.org/wiki/File:Colosseo_2020.jpg) by FeaturedPics (CC BY-SA 4.0).

Your browser asks these services for the parts of the map you look at. To use another source of satellite photos, open **Settings → Jupytour**.

If you share a map on a server, people on it can see where you stand when you are in their sight, and read notes left there.

## Contributing

Ideas, bugs and pull requests are welcome.

### Add a tour of a place you know

A tour is one small file, and every tour here opens in the online demo. Paste this into Claude Code, Codex or any other coding agent:

```text
Help me make a tour for Jupytour, which shows what you can really see from a place.
Fork and clone https://github.com/arjxn-py/jupytour, then read AGENTS.md and follow it.
Ask me which place I know well, and show me the tour before you open a pull request.
```

### Add a 3D model of a landmark

The models are in [their own repository](https://github.com/arjxn-py/jupytour-models), and Jupytour loads them from there. Paste this into your coding agent:

```text
Help me make a 3D model of a famous place for Jupytour.
Fork and clone https://github.com/arjxn-py/jupytour-models, then read AGENTS.md and follow it.
Ask me which place I want, and show me the model before you open a pull request.
```

### Work on the code

You need [Node.js](https://nodejs.org) and [pnpm](https://pnpm.io/installation):

```bash
git clone https://github.com/arjxn-py/jupytour.git
cd jupytour
pnpm install
pip install -e ".[test]"
jupyter labextension develop . --overwrite
pnpm run build
pytest
```

The browser tests are in `ui-tests`:

```bash
cd ui-tests
pnpm install
pnpm exec playwright install chromium
pnpm test
```

`python scripts/highlights.py` downloads the famous places again. It takes about 20 minutes.

## License

[BSD 3-Clause](https://github.com/arjxn-py/jupytour/blob/main/LICENSE)
