"""Zuordnung verschachtelter Konturen und geprüfte, rückverfolgbare Lochschlitze."""
import bisect
import math

from shapely.geometry import LineString, Point, Polygon
from shapely.ops import nearest_points

from profiles import CamError, TOLERANCE


def at(loop, phase):
    """Gemeinsamer Parameter erhält die Eckzuordnung beider Drahtenden."""
    points, parameters = loop
    phase = max(0., min(1., phase))
    i = max(0, min(len(points)-2, bisect.bisect_right(parameters, phase)-1))
    fraction = (phase-parameters[i])/(parameters[i+1]-parameters[i])
    return [p+(q-p)*fraction for p, q in zip(points[i], points[i+1])]


def project(loop, point, side):
    points, parameters = loop
    best = (math.inf, 0.)
    for i, (a, b) in enumerate(zip(points, points[1:])):
        a, b = a[side:side+2], b[side:side+2]
        delta = [y-x for x, y in zip(a, b)]
        length = sum(v*v for v in delta)
        fraction = max(0., min(1., sum((p-x)*v for p, x, v in zip(point, a, delta))/length)) if length else 0.
        distance = math.dist(point, [x+fraction*v for x, v in zip(a, delta)])
        if distance < best[0]:
            best = distance, parameters[i]+fraction*(parameters[i+1]-parameters[i])
    return best[1] % 1


def portion(loop, start, end):
    points, parameters = loop
    if end-start < 1e-10:
        return [at(loop, start)]
    return [at(loop, start), *[p[:] for p, t in zip(points, parameters) if start+1e-10 < t < end-1e-10], at(loop, end)]


def stitch(node, key, start=0.):
    """Außenrunde mit rekursiven Abstechern; jeden Schlitz exakt zurückfahren."""
    loop = rotate(node[key], start)
    result = [at(loop, 0.)]
    previous = 0.
    for child in sorted(node['children'], key=lambda item: (item['parent_phase']-start) % 1):
        phase = (child['parent_phase']-start) % 1
        result.extend(portion(loop, previous, phase)[1:])
        visit = stitch(child, key, child['child_phase'])
        result.extend(visit)
        result.append(at(loop, phase))
        previous = phase
    result.extend(portion(loop, previous, 1.)[1:])
    return result


def rotate(loop, phase):
    points, parameters = loop
    phase %= 1
    if phase < 1e-10:
        return loop
    visits = [(t-phase, p) for p, t in zip(points[:-1], parameters[:-1]) if t > phase+1e-10]
    visits += [(t+1-phase, p) for p, t in zip(points[:-1], parameters[:-1]) if t < phase-1e-10]
    start = at(loop, phase)
    return [start, *[p for _, p in visits], start[:]], [0., *[t for t, _ in visits], 1.]


def match_children(left, right, contours, parents):
    """Räumlich nächste eindeutige Paarung in normierten Elternkoordinaten.

    Minimale Gesamtkosten per ungarischem Verfahren, keine weitere Abhängigkeit.
    Die anschließende Zwischenquerschnittsprüfung sichert die Topologie ab.
    """
    if len(left) != len(right):
        raise CamError('Lochzuordnung: Beide Profile benötigen gleich viele Innenkonturen je Außenkontur.')
    if not left:
        return []
    descriptors = []
    for indices, side in ((left, 0), (right, 1)):
        x0, y0, x1, y1 = Polygon(contours[side][parents[side]]).bounds
        descriptors.append([((Polygon(contours[side][i]).centroid.x-x0)/(x1-x0),
                             (Polygon(contours[side][i]).centroid.y-y0)/(y1-y0)) for i in indices])
    costs = [[math.dist(a, b)**2 for b in descriptors[1]] for a in descriptors[0]]
    n = len(left)
    u, v, p, way = [0.]*(n+1), [0.]*(n+1), [0]*(n+1), [0]*(n+1)
    for i in range(1, n+1):
        p[0], j0 = i, 0
        minimum, used = [math.inf]*(n+1), [False]*(n+1)
        while True:
            used[j0] = True
            i0, delta, j1 = p[j0], math.inf, 0
            for j in range(1, n+1):
                if not used[j]:
                    current = costs[i0-1][j-1]-u[i0]-v[j]
                    if current < minimum[j]:
                        minimum[j], way[j] = current, j0
                    if minimum[j] < delta:
                        delta, j1 = minimum[j], j
            for j in range(n+1):
                if used[j]:
                    u[p[j]] += delta
                    v[j] -= delta
                else:
                    minimum[j] -= delta
            j0 = j1
            if p[j0] == 0:
                break
        while j0:
            j1 = way[j0]
            p[j0], j0 = p[j1], j1
    assignment = [(left[p[j]-1], right[j-1]) for j in range(1, n+1)]
    return sorted(assignment)


def mix(point, fraction):
    return [point[i]*(1-fraction)+point[i+2]*fraction for i in (0, 1)]


def topology_samples(parent, children):
    """Auch nach Abbrand müssen alle Kinder getrennt innerhalb des Elternteils liegen."""
    samples = []
    for key in ('nominal', 'compensated'):
        sections = []
        for step in range(21):
            fraction = step/20
            outer = Polygon([mix(p, fraction) for p in parent[key][0]])
            if not outer.is_valid or outer.area < 1e-6:
                raise CamError('Außenkontur kollabiert oder überschneidet sich zwischen den Profilebenen.')
            holes = [Polygon([mix(p, fraction) for p in child[key][0]]) for child in children]
            for i, hole in enumerate(holes):
                if (not hole.is_valid or hole.area < 1e-6 or not outer.contains(hole)
                        or outer.boundary.distance(hole.boundary) < 1e-7
                        or any(hole.intersects(other) for other in holes[:i])):
                    raise CamError('Innenkonturen berühren/überschneiden sich oder verlassen die Außenkontur '
                                   'zwischen den Profilebenen beziehungsweise nach Abbrand.')
            sections.append((outer.buffer(1e-7), [hole.buffer(-1e-7) for hole in holes]))
        samples.append(sections)
    return samples


def choose_bridge(parent, child, samples, previous, manual=None):
    """Kurze sichtbare Verbindung suchen; nominal und korrigiert in 21 Schnitten prüfen."""
    def valid(phases):
        for key, sections in zip(('nominal', 'compensated'), samples):
            a, b = at(parent[key], phases[0]), at(child[key], phases[1])
            if math.dist(a, b) < 1e-6:
                return False
            for step, (outer, holes) in enumerate(sections):
                fraction = step/20
                line = LineString([mix(a, fraction), mix(b, fraction)])
                if not outer.covers(line) or any(line.intersects(hole) for hole in holes):
                    return False
                for other in previous:
                    other_line = LineString([mix(p, fraction) for p in other[key]])
                    if line.intersects(other_line):
                        return False
        return True

    if manual is not None:
        phases = manual
        if not valid(phases):
            raise CamError('Manuelle Lochverbindung durchquert eine andere Kontur oder Verbindung. '
                           'Übergangspunkte entlang der Konturen verschieben oder Automatik wiederherstellen.')
        return phases
    parent_loop, child_loop = parent['nominal'], child['nominal']
    candidates = set()
    for side in (0, 2):
        a, b = nearest_points(LineString([p[side:side+2] for p in parent_loop[0]]),
                              LineString([p[side:side+2] for p in child_loop[0]]))
        candidates.add((project(parent_loop, a.coords[0], side), project(child_loop, b.coords[0], side)))
    for source, target, reverse in ((parent_loop, child_loop, False), (child_loop, parent_loop, True)):
        phases = set(source[1][::max(1, len(source[1])//32)]) | {i/32 for i in range(32)}
        target_lines = [LineString([p[side:side+2] for p in target[0]]) for side in (0, 2)]
        for phase in phases:
            a = at(source, phase)
            for side, line in zip((0, 2), target_lines):
                b = line.interpolate(line.project(Point(a[side:side+2])))
                pair = phase % 1, project(target, b.coords[0], side)
                candidates.add(pair[::-1] if reverse else pair)
    lengths = {phases: math.dist(at(parent_loop, phases[0]), at(child_loop, phases[1])) for phases in candidates}
    shortest = min(lengths.values())
    # Unterschiede unterhalb der Importauflösung sind gleichwertig. Dann den
    # Anfang bevorzugen: beim konzentrischen Ring z.B. direkt radial zum Loch.
    candidates = sorted(candidates, key=lambda phases: (
        int((lengths[phases]-shortest)/(TOLERANCE*math.sqrt(2))),
        min(phases[0], 1-phases[0]), lengths[phases], phases))
    for phases in candidates:
        if valid(phases):
            return phases
    raise CamError('Keine direkte Lochverbindung ohne Konturdurchquerung gefunden. '
                   'Konturen oder Lochzuordnung prüfen; Übergang manuell verschieben.')
