"""
Christmas tree drawn with Python's turtle module.

Run:  python christmas_tree.py
Needs only the standard library (turtle uses tkinter).
"""

import math
import random
import turtle

WIDTH, HEIGHT = 800, 700
BG = "#0b1633"  # night-sky navy


def setup_screen():
    screen = turtle.Screen()
    screen.setup(WIDTH, HEIGHT)
    screen.bgcolor(BG)
    screen.title("Merry Christmas!")
    screen.tracer(0)  # draw instantly; we call update() ourselves
    return screen


def make_pen():
    pen = turtle.Turtle()
    pen.hideturtle()
    pen.speed(0)
    pen.penup()
    return pen


def filled_polygon(pen, points, color):
    pen.goto(points[0])
    pen.color(color)
    pen.begin_fill()
    pen.pendown()
    for p in points[1:] + [points[0]]:
        pen.goto(p)
    pen.end_fill()
    pen.penup()


def draw_ground(pen):
    # snowy hill along the bottom
    pen.goto(-WIDTH / 2, -HEIGHT / 2)
    pen.color("#e8eef7")
    pen.begin_fill()
    pen.goto(-WIDTH / 2, -230)
    for x in range(-WIDTH // 2, WIDTH // 2 + 1, 20):
        y = -235 + 12 * ((x / 140) ** 2 % 1 - 0.5)
        pen.goto(x, y)
    pen.goto(WIDTH / 2, -HEIGHT / 2)
    pen.end_fill()


def draw_trunk(pen):
    filled_polygon(pen, [(-25, -250), (25, -250), (25, -190), (-25, -190)],
                   "#6b3e1f")


def draw_tree(pen):
    """Stack of overlapping triangles, darker at the bottom."""
    layers = [
        # (half-width, base_y, top_y, color)
        (210, -195, -40, "#0f5a2a"),
        (175, -110, 40, "#147034"),
        (140, -30, 115, "#18843e"),
        (100, 45, 185, "#1d9a48"),
        (60, 120, 240, "#22b052"),
    ]
    for half, base, top, color in layers:
        filled_polygon(pen, [(-half, base), (half, base), (0, top)], color)
    return layers


def draw_garland(pen, layers):
    """Gold tinsel swooping across each layer."""
    pen.pensize(3)
    pen.color("#f2c94c")
    for half, base, top, _ in layers[:-1]:
        y = base + 25
        w = half * (1 - (y - base) / (top - base)) - 8
        pen.goto(-w, y)
        pen.pendown()
        steps = 24
        for i in range(steps + 1):
            x = -w + 2 * w * i / steps
            sag = 14 * (1 - (2 * i / steps - 1) ** 2)
            pen.goto(x, y - sag)
        pen.penup()
    pen.pensize(1)


def inside_tree(x, y, layers):
    for half, base, top, _ in layers:
        if base <= y <= top:
            if abs(x) <= half * (top - y) / (top - base) - 12:
                return True
    return False


def draw_ornaments(pen, layers, rng):
    colors = ["#e63946", "#f4a261", "#4cc9f0", "#f72585", "#ffd60a",
              "#ffffff", "#9d4edd"]
    placed = []
    attempts = 0
    while len(placed) < 34 and attempts < 4000:
        attempts += 1
        x, y = rng.uniform(-200, 200), rng.uniform(-185, 225)
        if not inside_tree(x, y, layers):
            continue
        if any((x - px) ** 2 + (y - py) ** 2 < 30 ** 2 for px, py in placed):
            continue
        placed.append((x, y))
        r = rng.choice([7, 8, 9])
        pen.goto(x, y - r)
        pen.color(rng.choice(colors))
        pen.begin_fill()
        pen.circle(r)
        pen.end_fill()
        # little shine
        pen.goto(x - r / 3, y + r / 4)
        pen.dot(3, "white")


def draw_star(pen, cx, cy, size, color="#ffd60a"):
    # soft glow
    for radius, shade in [(70, "#1a2550"), (52, "#2b3463"), (38, "#4a4a6a")]:
        pen.goto(cx, cy)
        pen.dot(radius, shade)
    # 10-point outline (outer/inner tips) so the whole star fills solidly

    pts = []
    for i in range(10):
        r = size if i % 2 == 0 else size * 0.42
        a = math.radians(90 + 36 * i)
        pts.append((cx + r * math.cos(a), cy + r * math.sin(a)))
    filled_polygon(pen, pts, color)


def draw_presents(pen):
    boxes = [(-150, -250, 60, 45, "#e63946", "#ffd60a"),
             (95, -250, 55, 55, "#4361ee", "#ffffff"),
             (-80, -250, 40, 32, "#9d4edd", "#4cc9f0")]
    for x, y, w, h, box, ribbon in boxes:
        filled_polygon(pen, [(x, y), (x + w, y), (x + w, y + h), (x, y + h)], box)
        filled_polygon(pen, [(x + w / 2 - 4, y), (x + w / 2 + 4, y),
                             (x + w / 2 + 4, y + h), (x + w / 2 - 4, y + h)], ribbon)
        filled_polygon(pen, [(x, y + h / 2 - 4), (x + w, y + h / 2 - 4),
                             (x + w, y + h / 2 + 4), (x, y + h / 2 + 4)], ribbon)


def draw_moon(pen):
    pen.goto(300, 260)
    pen.dot(70, "#f6f1d1")
    pen.goto(318, 270)
    pen.dot(62, BG)  # bite out of it -> crescent


def draw_text(pen):
    pen.goto(0, -320)
    pen.color("#c1121f")
    pen.write("Merry Christmas!", align="center",
              font=("Georgia", 34, "bold italic"))


def make_snow(rng, count=110):
    flakes = []
    for _ in range(count):
        f = turtle.Turtle(shape="circle")
        f.hideturtle()
        f.penup()
        f.color("white")
        s = rng.uniform(0.15, 0.4)
        f.shapesize(s, s)
        f.goto(rng.uniform(-WIDTH / 2, WIDTH / 2),
               rng.uniform(-HEIGHT / 2, HEIGHT / 2))
        f.showturtle()
        flakes.append((f, rng.uniform(1, 3.5)))
    return flakes


def animate_snow(screen, flakes, rng, frames=None):
    """Make the flakes fall. frames=None runs forever."""
    frame = 0

    def step():
        nonlocal frame
        for f, speed in flakes:
            x, y = f.position()
            y -= speed
            x += rng.uniform(-0.8, 0.8)
            if y < -HEIGHT / 2:
                y = HEIGHT / 2
                x = rng.uniform(-WIDTH / 2, WIDTH / 2)
            f.goto(x, y)
        screen.update()
        frame += 1
        if frames is None or frame < frames:
            screen.ontimer(step, 30)

    step()


def main():
    rng = random.Random(25)  # fixed seed -> same tree every run
    screen = setup_screen()
    pen = make_pen()

    draw_moon(pen)
    draw_ground(pen)
    draw_trunk(pen)
    layers = draw_tree(pen)
    draw_garland(pen, layers)
    draw_ornaments(pen, layers, rng)
    draw_star(pen, 0, 245, 32)
    draw_presents(pen)
    draw_text(pen)

    flakes = make_snow(rng)
    screen.update()
    animate_snow(screen, flakes, rng)
    screen.mainloop()


if __name__ == "__main__":
    main()
