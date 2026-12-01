type ParentNode<Parent> = {
    kind: "parent";
    payload: Parent | null;
    isBlank: boolean;
    unmergedLeaves: number[]
};

type LeafNode<Leaf> = {
    kind: "leaf";
    payload: Leaf | null;
    isBlank: boolean;
};

type TreeKemNode<Parent, Leaf> = ParentNode<Parent> | LeafNode<Leaf>;

export class MlsTreeKem<Parent, Leaf> {
    private nodes: TreeKemNode<Parent, Leaf>[] = [];

    public get nodeCount(): number {
        return this.nodes.length;
    }

    public get leafCount(): number {
        return Math.ceil(this.nodes.length / 2);
    }

    public get rootIndex(): number | null {
        if (this.nodes.length === 0) return null;
        return this.rootForLeafCount(this.leafCount);
    }

    public isLeafIndex(index: number): boolean {
        return index >= 0 && index % 2 === 0;
    }

    public addLeaf(payload: Leaf): number {
        const leafIndex = this.leafCount * 2;
        while (this.nodes.length <= leafIndex) {
            const index = this.nodes.length;
            this.nodes.push(index % 2 === 0
                ? { kind: "leaf", payload: null, isBlank: true }
                : { kind: "parent", payload: null, isBlank: true, unmergedLeaves: [] }
            );
        }
        this.nodes[leafIndex] = {
            kind: "leaf",
            payload,
            isBlank: false
        };
        return leafIndex;
    }

    public blankLeafAndDirectPath(leafIndex: number): void {
        if (leafIndex < 0 || !this.isLeafIndex(leafIndex) || leafIndex >= this.nodes.length) {
            throw new RangeError(`Invalid leaf index: ${leafIndex}`);
        }
        this.nodes[leafIndex] = {
            kind: "leaf",
            payload: null,
            isBlank: true
        };
        for (const ancestorIndex of this.directPath(leafIndex)) {
            const ancestor = this.nodes[ancestorIndex];
            if (ancestor && ancestor.kind === 'parent') {
                ancestor.payload = null;
                ancestor.isBlank = true;
                ancestor.unmergedLeaves = [];
            }
        }
    }

    public directPath(leafIndex: number): number[] {
        const root = this.rootIndex;
        if (root === null || leafIndex === root) {
            return [];
        }

        const path: number[] = [];
        let current = leafIndex;

        while (current !== root) {
            current = this.parentIndex(current);
            path.push(current);
        }

        return path;
    }

    public parentIndex(index: number): number {
        const root = this.rootIndex;
        if (root === null || index === root) {
            throw new RangeError(`Node ${index} has no parent`);
        }

        const k = this.level(index);
        const bit = (index >> (k + 1)) & 1;
        return bit === 0
            ? index + (1 << k)
            : index - (1 << k);
    }

    public leftChildIndex(index: number): number {
        if (this.isLeafIndex(index)) {
            throw new RangeError(`Leaf node ${index} has no children`);
        }
        const k = this.level(index);
        return index - (1 << (k - 1));
    }

    public rightChildIndex(index: number): number {
        if (this.isLeafIndex(index)) {
            throw new RangeError(`Leaf node ${index} has no children`);
        }
        const k = this.level(index);
        return index + (1 << (k - 1));
    }

    public level(index: number): number {
        if (index % 2 === 0) {
            return 0;
        }
        let trailingOnes = 0;
        let x = index;
        while ((x & 1) === 1) {
            trailingOnes++;
            x >>= 1;
        }
        return trailingOnes;
    }

    private rootForLeafCount(leafCount: number): number {
        const width = 2 * (leafCount - 1) + 1;
        const bitLength = 32 - Math.clz32(width);
        return (1 << (bitLength - 1)) - 1;
    }
}