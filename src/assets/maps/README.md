# Home map land outline

`home-land.json` is Natural Earth's 1:110m land GeoJSON, with feature properties reduced to stable local names. Geometry and coordinates are retained. It is a bundled background only; facility positions come exclusively from VERIFI's existing ZIP-coordinate lookup. No network tiles or geocoding are used at runtime.

`home-us-state-lines.json` contains only the U.S. line coordinates from the Natural Earth 1:110m Admin 1 boundaries layer. The built-in Home facility map draws these lines over the land outline.

`home-facility-water-and-borders.json` contains the matching Natural Earth lake polygons and the three land-boundary lines between the U.S. and Canada or Mexico. The lakes make shoreline interruptions in the state outlines visible.

- [Natural Earth source GeoJSON](https://github.com/nvkelso/natural-earth-vector/blob/master/geojson/ne_110m_land.geojson)
- [Natural Earth Admin 1 source GeoJSON](https://github.com/nvkelso/natural-earth-vector/blob/v5.1.2/geojson/ne_110m_admin_1_states_provinces_lines.geojson)
- [Natural Earth lakes source GeoJSON](https://github.com/nvkelso/natural-earth-vector/blob/v5.1.2/geojson/ne_110m_lakes.geojson)
- [Natural Earth international boundaries source GeoJSON](https://github.com/nvkelso/natural-earth-vector/blob/v5.1.2/geojson/ne_110m_admin_0_boundary_lines_land.geojson)
- [Natural Earth public-domain terms](https://www.naturalearthdata.com/about/terms-of-use/)
