import * as echarts from 'echarts/core';
export { echarts };
import {
  PieChart,
  PieSeriesOption,
  SunburstChart,
  SunburstSeriesOption,
  SankeyChart,
  SankeySeriesOption,
  TreemapChart,
  TreemapSeriesOption,
  BarChart,
  BarSeriesOption,
  CustomChart,
  CustomSeriesOption,
  HeatmapChart,
  HeatmapSeriesOption,
  LineChart,
  LineSeriesOption,
  LinesChart,
  LinesSeriesOption,
  ScatterChart,
  ScatterSeriesOption
} from 'echarts/charts';
import {
  AriaComponent,
  AriaComponentOption,
  DataZoomComponent,
  DataZoomComponentOption,
  DatasetComponent,
  DatasetComponentOption,
  GeoComponent,
  GeoComponentOption,
  GridComponent,
  GridComponentOption,
  LegendComponent,
  LegendComponentOption,
  MarkAreaComponent,
  MarkAreaComponentOption,
  MarkLineComponent,
  MarkLineComponentOption,
  TitleComponent,
  TitleComponentOption,
  ToolboxComponent,
  ToolboxComponentOption,
  TooltipComponent,
  TooltipComponentOption,
  TransformComponent,
  VisualMapComponent,
  VisualMapComponentOption
} from 'echarts/components';
import { CanvasRenderer } from 'echarts/renderers';
import { LabelLayout, LegacyGridContainLabel } from 'echarts/features';

echarts.use([
  AriaComponent,
  PieChart,
  SunburstChart,
  SankeyChart,
  TreemapChart,
  BarChart,
  CustomChart,
  HeatmapChart,
  LineChart,
  LinesChart,
  ScatterChart,
  DataZoomComponent,
  DatasetComponent,
  GeoComponent,
  GridComponent,
  LegendComponent,
  MarkAreaComponent,
  MarkLineComponent,
  TitleComponent,
  ToolboxComponent,
  TooltipComponent,
  TransformComponent,
  VisualMapComponent,
  CanvasRenderer,
  LabelLayout,
  LegacyGridContainLabel
]);

export type V1EChartsOption = echarts.ComposeOption<
  | PieSeriesOption
  | SunburstSeriesOption
  | SankeySeriesOption
  | TreemapSeriesOption
  | BarSeriesOption
  | CustomSeriesOption
  | HeatmapSeriesOption
  | LineSeriesOption
  | LinesSeriesOption
  | ScatterSeriesOption
  | AriaComponentOption
  | DataZoomComponentOption
  | DatasetComponentOption
  | GeoComponentOption
  | GridComponentOption
  | LegendComponentOption
  | MarkAreaComponentOption
  | MarkLineComponentOption
  | TitleComponentOption
  | ToolboxComponentOption
  | TooltipComponentOption
  | VisualMapComponentOption
>;
