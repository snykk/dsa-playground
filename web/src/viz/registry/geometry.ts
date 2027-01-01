/** Visualization registry: Computational geometry (points, lines and circles, segment intersection, polygon area and point in polygon, convex hull, rotating calipers, closest pair, sweep line, Bentley-Ottmann). */
import type { AnyVizSpec } from '../core/types';
import type { VizInfo } from '../catalog';

const BASIC = 'Algorithms/Computational_Geometry/Basic_Geometry';
const ADV = 'Algorithms/Computational_Geometry/Advanced_Geometry';

export const entries: VizInfo[] = [
  {
    id: 'point-line-circle',
    title: 'Point, Line and Circle',
    group: 'Geometry',
    blurb: 'The cross product as a signed area that tells a left turn from a right one, plus distance, dot product, angle, point in triangle and in circle.',
    topics: [`${BASIC}/Point_Line_Circle`, BASIC, 'Algorithms/Computational_Geometry'],
  },
  {
    id: 'line-intersection',
    title: 'Line Intersection',
    group: 'Geometry',
    blurb: 'Four orientation signs decide whether two segments meet; collinear ends fall back on a bounding-box test, and only then is the point computed.',
    topics: [`${BASIC}/Line_Intersection`, BASIC, 'Algorithms/Computational_Geometry'],
  },
  {
    id: 'polygon-area-and-point-in-polygon',
    title: 'Polygon Area and Point in Polygon',
    group: 'Geometry',
    blurb: 'The shoelace sum adds one signed triangle per edge; then a ray from each point counts the edges it crosses, with signs for the winding number.',
    topics: [`${BASIC}/Polygon_Area_and_Point_in_Polygon`, BASIC, 'Algorithms/Computational_Geometry'],
  },
  {
    id: 'convex-hull',
    title: "Convex Hull (Graham's scan)",
    group: 'Geometry',
    blurb: 'Sort the points by angle around the lowest one, then keep a stack that pops every point where the walk does not turn left.',
    topics: [`${ADV}/Convex_Hull`, ADV, 'Algorithms/Computational_Geometry'],
  },
  {
    id: 'jarvis-march',
    title: 'Convex Hull (Jarvis march)',
    group: 'Geometry',
    blurb: 'Gift wrapping: from each hull vertex, swing a ray to the most clockwise point, until the wrap returns to the start.',
    topics: [`${ADV}/Convex_Hull`, ADV],
  },
  {
    id: 'rotating-calipers',
    title: 'Rotating Calipers',
    group: 'Geometry',
    blurb: 'Two parallel jaws turn edge by edge around a convex polygon; a pointer that only moves forward finds the diameter and the width in O(n).',
    topics: [`${ADV}/Rotating_Calipers`, ADV, 'Algorithms/Computational_Geometry'],
  },
  {
    id: 'closest-pair',
    title: 'Closest Pair of Points',
    group: 'Geometry',
    blurb: 'Split at a vertical line, solve both halves, then measure only the few strip points within d of the line, in y order.',
    topics: [`${ADV}/Closest_Pair_of_Points`, ADV, 'Algorithms/Computational_Geometry'],
  },
  {
    id: 'sweep-line-segments',
    title: 'Sweep Line: Segment Intersection (Shamos-Hoey)',
    group: 'Geometry',
    blurb: 'A vertical line stops at every segment end; the segments it crosses stay ordered by height, and only neighbours are tested for an intersection.',
    topics: [`${ADV}/Sweep_Line`, ADV, 'Algorithms/Computational_Geometry'],
  },
  {
    id: 'sweep-line-rectangles',
    title: 'Sweep Line: Union of Rectangles',
    group: 'Geometry',
    blurb: 'Between two rectangle edges the covered length at the line stays the same; a segment tree over the y coordinates keeps it, slab by slab.',
    topics: [`${ADV}/Sweep_Line`],
  },
  {
    id: 'bentley-ottmann',
    title: 'Bentley-Ottmann',
    group: 'Geometry',
    blurb: 'Every intersection of a set of segments: each crossing of two neighbours becomes an event, where the line stops and swaps them in its status.',
    topics: [`${ADV}/Bentley_Ottmann`, ADV, 'Algorithms/Computational_Geometry'],
  },
];

export const loaders: Record<string, () => Promise<AnyVizSpec>> = {
  'point-line-circle': () => import('../specs/geometry').then((m) => m.pointLineCircleSpec),
  'line-intersection': () => import('../specs/geometry').then((m) => m.lineIntersectionSpec),
  'polygon-area-and-point-in-polygon': () => import('../specs/geometry').then((m) => m.polygonSpec),
  'convex-hull': () => import('../specs/geometry').then((m) => m.convexHullSpec),
  'jarvis-march': () => import('../specs/geometry').then((m) => m.jarvisMarchSpec),
  'rotating-calipers': () => import('../specs/geometry').then((m) => m.rotatingCalipersSpec),
  'closest-pair': () => import('../specs/geometry').then((m) => m.closestPairSpec),
  'sweep-line-segments': () => import('../specs/geometry').then((m) => m.shamosHoeySpec),
  'sweep-line-rectangles': () => import('../specs/geometry').then((m) => m.rectangleUnionSpec),
  'bentley-ottmann': () => import('../specs/geometry').then((m) => m.bentleyOttmannSpec),
};
