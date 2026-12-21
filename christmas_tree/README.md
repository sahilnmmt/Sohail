# Python Christmas Tree

A Christmas tree drawn with Python's built-in `turtle` module, with falling snow.

![output](output.png)

```bash
python christmas_tree.py
```

No extra packages are needed. On Linux you may need Tk installed (`sudo apt install python3-tk`).

## How it works

1. **Screen**: a navy night sky. `tracer(0)` turns off step-by-step drawing so we control when the screen refreshes.
2. **Tree**: five stacked filled triangles, darker at the bottom and lighter at the top.
3. **Garland**: gold curves, a parabola sag across each layer.
4. **Ornaments**: random coloured circles, kept only if they land inside the tree and don't overlap. A fixed random seed gives the same tree every run.
5. **Star**: a 10-point polygon (outer/inner tips) on top of a soft glow made of stacked dots.
6. **Extras**: trunk, presents, a crescent moon, a snowy ground and the greeting.
7. **Snow**: about 110 small circle-shaped turtles that fall and drift. `ontimer` moves them every 30 ms and wraps them back to the top.
