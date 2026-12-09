"""Gera a imagem abstrata do painel de login e cadastro (auth-cover.jpg).

Fundo escuro no mesmo tom do fundo de reserva do painel (#1C1A14), manchas
suaves em dourado e no azul-petróleo do botão (#162D3A), linhas finas em onda
e grão leve. Não usa foto nem marca de terceiros.

Uso (precisa do Pillow; o contêiner de desenvolvimento já tem):

    python3 scripts/generate-auth-cover.py [saida.jpg]

Sem argumento, grava em servers/nextjs/public/auth-cover.jpg. As formas usam
semente fixa; o grão vem do gerador de ruído do Pillow, então os bytes podem
variar entre execuções sem mudar a aparência. O teste
servers/nextjs/tests/auth-layout.test.mjs exige JPEG abaixo de 300 KB.
"""
import math
import random
import sys
from pathlib import Path

from PIL import Image, ImageChops, ImageDraw, ImageFilter

WIDTH, HEIGHT = 1600, 2000
DEFAULT_OUTPUT = Path(__file__).resolve().parent.parent / "servers/nextjs/public/auth-cover.jpg"

# (centro x, centro y, raio, cor, opacidade)
BLOBS = [
    (1250, 380, 620, (176, 132, 58), 150),  # dourado, canto superior direito
    (300, 1650, 700, (22, 45, 58), 220),    # azul-petróleo, canto inferior esquerdo
    (900, 1050, 520, (120, 84, 40), 110),   # âmbar no centro
    (200, 300, 380, (40, 62, 74), 120),     # azul frio, canto superior esquerdo
    (1400, 1750, 420, (150, 108, 52), 90),  # dourado fraco, canto inferior direito
]


def blob(cx, cy, r, color, alpha):
    layer = Image.new("RGB", (WIDTH, HEIGHT), color)
    mask = Image.new("L", (WIDTH, HEIGHT), 0)
    ImageDraw.Draw(mask).ellipse((cx - r, cy - r, cx + r, cy + r), fill=alpha)
    return layer, mask.filter(ImageFilter.GaussianBlur(r * 0.55))


def generate():
    random.seed(20261209)
    image = Image.new("RGB", (WIDTH, HEIGHT), (28, 26, 20))

    for cx, cy, r, color, alpha in BLOBS:
        layer, mask = blob(cx, cy, r, color, alpha)
        image = Image.composite(layer, image, mask)

    # Linhas finas em onda, como fitas de luz.
    lines = Image.new("L", (WIDTH, HEIGHT), 0)
    draw = ImageDraw.Draw(lines)
    for i in range(14):
        amp = 120 + i * 9
        phase = i * 0.22
        y0 = 620 + i * 46
        points = [
            (x, y0 + amp * math.sin(x / 260 + phase) + 0.18 * (x - WIDTH / 2) * math.sin(phase))
            for x in range(-40, WIDTH + 41, 8)
        ]
        draw.line(points, fill=70 - i * 3, width=2)
    lines = lines.filter(ImageFilter.GaussianBlur(1.2))
    image = Image.composite(Image.new("RGB", (WIDTH, HEIGHT), (232, 196, 128)), image, lines)

    # Vinheta para as bordas não brigarem com os cantos arredondados do painel.
    vignette = Image.new("L", (WIDTH, HEIGHT), 0)
    ImageDraw.Draw(vignette).ellipse((-WIDTH * 0.25, -HEIGHT * 0.2, WIDTH * 1.25, HEIGHT * 1.2), fill=255)
    vignette = vignette.filter(ImageFilter.GaussianBlur(260))
    image = Image.composite(image, Image.new("RGB", (WIDTH, HEIGHT), (18, 16, 12)), vignette)

    # Grão leve para evitar faixas no gradiente depois da compressão JPEG.
    noise = Image.effect_noise((WIDTH, HEIGHT), 18).convert("RGB")
    return ImageChops.blend(image, ImageChops.overlay(image, noise), 0.18)


def main(argv):
    output = Path(argv[1]) if len(argv) > 1 else DEFAULT_OUTPUT
    generate().save(output, "JPEG", quality=82, optimize=True, progressive=True)
    print(f"{output} ({output.stat().st_size} bytes)")


if __name__ == "__main__":
    main(sys.argv)
