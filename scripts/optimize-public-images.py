"""Generate bounded WebP variants for bundled PNG artwork. Requires Pillow.
Original design assets remain available; UI references use the generated variants.
"""
from pathlib import Path
from PIL import Image
import json
root=Path(__file__).resolve().parents[1]
replacements={}; before=after=0
for source in (root/'public/assets').rglob('*.png'):
    if source.stat().st_size<32768: continue
    target=source.with_suffix('.webp')
    with Image.open(source) as picture:
        picture.thumbnail((1280,1280),Image.Resampling.LANCZOS)
        picture.save(target,'WEBP',quality=82,method=6)
    if target.stat().st_size>=source.stat().st_size:
        continue
    before+=source.stat().st_size;after+=target.stat().st_size
    replacements['/'+str(source.relative_to(root/'public'))]='/'+str(target.relative_to(root/'public'))
for directory in ['views','components','scripts']:
    for path in (root/directory).rglob('*'):
        if path.suffix not in ['.tsx','.ts','.css','.mjs']:continue
        original=path.read_text();content=original
        for old,new in replacements.items():content=content.replace(old,new)
        if content!=original:path.write_text(content)
print(json.dumps({'variants':len(replacements),'original_bytes':before,'optimized_bytes':after,'saved_bytes':before-after}))
