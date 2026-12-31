"""Generate the launcher banner using the CI host's packaged DejaVu Sans."""
from PIL import Image, ImageDraw, ImageFont
from pathlib import Path
out = Path(__file__).parent / 'src/main/res/drawable-xhdpi'
out.mkdir(parents=True, exist_ok=True)
im = Image.new("RGB", (640,360), "#101331")
draw = ImageDraw.Draw(im)
font = ImageFont.truetype("DejaVuSans-Bold.ttf", 65)
draw.rounded_rectangle((24,24,615,335), 36, outline="#7364FF", width=5)
draw.polygon([(294,72),(294,152),(364,112)],fill="#A1EAFF")
draw.text((320,212),"HelloView",font=font,fill="#FFFFFF",anchor="mm")
draw.text((320,279),"T V",font=ImageFont.truetype("DejaVuSans-Bold.ttf",30),fill="#A1EAFF",anchor="mm")
im.resize((320,180), Image.Resampling.LANCZOS).save(out/'tv_banner.png')
