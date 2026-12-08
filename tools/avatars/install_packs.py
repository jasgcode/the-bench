# Extract the downloaded MPFB asset packs into MPFB's user data directory.
# Run by build_judges.sh inside the isolated Blender profile.
import glob
import os
import sys
from importlib import import_module

pkg = [k for k in sys.modules if k.endswith(".mpfb") and k.startswith("bl_ext")][0]
AssetService = import_module(pkg + ".services.assetservice").AssetService
LocationService = import_module(pkg + ".services.locationservice").LocationService

data = LocationService.get_user_data()
os.makedirs(data, exist_ok=True)
for z in sorted(glob.glob(os.path.join(os.environ["PACKS_DIR"], "*.zip"))):
    err = AssetService.fix_and_extract_asset_pack_zip(z, data)
    if err:
        raise SystemExit(f"{os.path.basename(z)}: {err}")
AssetService.rescan_pack_metadata()
print("PACKS", AssetService.get_pack_names())
