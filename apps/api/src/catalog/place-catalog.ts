import { WEEKDAYS, type MenuItem, type Place } from '../domain/types';

/**
 * The checked places, read only. The API, the agent's tools, the validator and the agent command
 * all read the same catalog, loaded once from data/ (decision D3). Search is a function over it
 * (places module), not part of this seam.
 */
export interface PlaceCatalog {
  places(): readonly Place[];
  get(placeId: string): Place | undefined;
  menu(placeId: string): readonly MenuItem[];
  item(itemId: string): MenuItem | undefined;
  /**
   * Motorbike minutes from one place to another, by direction (A→B may differ from B→A);
   * undefined when either is not a node or the matrix has no route (null).
   */
  travelMinutes(fromId: string, toId: string): number | undefined;
  /** Whether the travel matrix lists this id, whatever its minutes. */
  isTravelNode(id: string): boolean;
  /** Product owners' decision 1: some opening period and at least one menu item. */
  isCandidate(place: Place): boolean;
}

/** Nest injection token: the API, the tools and the plan-run endpoints share one catalog. */
export const PLACE_CATALOG = Symbol('PlaceCatalog');

export interface TravelMatrix {
  placeIds: string[];
  /** null: no known route. */
  minutes: (number | null)[][];
}

export class InMemoryPlaceCatalog implements PlaceCatalog {
  private readonly byId: Map<string, Place>;
  private readonly menus = new Map<string, MenuItem[]>();
  private readonly items: Map<string, MenuItem>;
  private readonly matrixIndex: Map<string, number>;

  constructor(
    private readonly allPlaces: readonly Place[],
    menuItems: readonly MenuItem[],
    private readonly matrix: TravelMatrix,
  ) {
    this.byId = new Map(allPlaces.map((p) => [p.id, p]));
    this.items = new Map(menuItems.map((m) => [m.id, m]));
    for (const item of menuItems) {
      const list = this.menus.get(item.placeId) ?? [];
      list.push(item);
      this.menus.set(item.placeId, list);
    }
    this.matrixIndex = new Map(matrix.placeIds.map((id, i) => [id, i]));
  }

  places(): readonly Place[] {
    return this.allPlaces;
  }

  get(placeId: string): Place | undefined {
    return this.byId.get(placeId);
  }

  menu(placeId: string): readonly MenuItem[] {
    return this.menus.get(placeId) ?? [];
  }

  item(itemId: string): MenuItem | undefined {
    return this.items.get(itemId);
  }

  travelMinutes(fromId: string, toId: string): number | undefined {
    const from = this.matrixIndex.get(fromId);
    const to = this.matrixIndex.get(toId);
    if (from === undefined || to === undefined) return undefined;
    return this.matrix.minutes[from]?.[to] ?? undefined;
  }

  isTravelNode(id: string): boolean {
    return this.matrixIndex.has(id);
  }

  isCandidate(place: Place): boolean {
    const hasHours = WEEKDAYS.some((day) => place.openingHours[day].length > 0);
    return hasHours && this.menu(place.id).length > 0;
  }
}
