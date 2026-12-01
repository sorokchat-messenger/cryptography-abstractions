export type LeafNodeState<LeafSecret, LeafPublic> = {
    readonly kind: "leaf";
    readonly isBlank: boolean;
    readonly secret: LeafSecret | null;
    readonly publicData: LeafPublic | null;
};

export type ParentNodeState<ParentSecret, ParentPublic> = Omit<LeafNodeState<ParentSecret, ParentPublic>, 'kind'> & {
    kind: "parent";
    unmergedLeaves: number[];
};

export type TreeKemNodeState<LeafSecret, LeafPublic, ParentSecret, ParentPublic> =
    | LeafNodeState<LeafSecret, LeafPublic>
    | ParentNodeState<ParentSecret, ParentPublic>;

export type EncryptedPathTarget<Encrypted> = {
    readonly copathNodeIndex: number;
    readonly recipientNodeIndex: number;
    readonly ciphertext: Encrypted;
};

export type UpdatePathResult<ParentPublic, Encrypted> = {
    readonly pathNodeIndices: number[];
    readonly updatedParentPublics: ReadonlyArray<{
        readonly nodeIndex: number;
        readonly publicData: ParentPublic;
    }>;
    readonly encryptedPathSecrets: ReadonlyArray<EncryptedPathTarget<Encrypted>>;
};

export type UpdatePathCallbacks<
    LeafSecret,
    LeafPublic,
    ParentSecret,
    ParentPublic,
    Encrypted,
> = {
    readonly toLeafPublic: (leafSecret: LeafSecret) => LeafPublic;
    readonly deriveInitialParentSecret: (
        leafSecret: LeafSecret,
        firstParentIndex: number,
    ) => ParentSecret;
    readonly deriveNextParentSecret: (
        previousParentSecret: ParentSecret,
        parentIndex: number,
    ) => ParentSecret;
    readonly toParentPublic: (
        parentSecret: ParentSecret,
        parentIndex: number,
    ) => ParentPublic;
    readonly encryptSecretForNode: (
        recipientNodeIndex: number,
        secretToEncrypt: ParentSecret,
    ) => Encrypted;
};

export class MlsTreeKem<LeafSecret, LeafPublic, ParentSecret, ParentPublic> {
    private readonly nodes: TreeKemNodeState<LeafSecret, LeafPublic, ParentSecret, ParentPublic>[] = [];

    public get nodeCount(): number {
        return this.nodes.length;
    }

    public get leafCount(): number {
        return Math.ceil(this.nodes.length / 2);
    }

    public get rootIndex(): number | null {
        if (this.nodes.length === 0) {
            return null;
        }
        return this.rootIndexForLeafCount(this.leafCount);
    }

    public isLeafIndex(index: number): boolean {
        return Number.isInteger(index) && index >= 0 && index % 2 === 0;
    }

    public level(index: number): number {
        if (!Number.isInteger(index) || index < 0) {
            throw new RangeError(`Invalid node index: ${index}`);
        }
        if (index % 2 === 0) {
            return 0;
        }
        let trailingOnes = 0;
        let value = index;
        while ((value & 1) === 1) {
            trailingOnes += 1;
            value >>= 1;
        }
        return trailingOnes;
    }

    public getNode(
        index: number,
    ): Readonly<
        TreeKemNodeState<LeafSecret, LeafPublic, ParentSecret, ParentPublic>
    > | null {
        if (!Number.isInteger(index) || index < 0 || index >= this.nodes.length) {
            return null;
        }
        return this.nodes[index] ?? null;
    }

    public getParentIndex(index: number): number | null {
        const root = this.rootIndex;
        if (
            root === null ||
            index === root ||
            !Number.isInteger(index) ||
            index < 0 ||
            index >= this.nodes.length
        ) {
            return null;
        }
        const nodeLevel = this.level(index);
        const bit = (index >> (nodeLevel + 1)) & 1;
        return bit === 0 ? index + (1 << nodeLevel) : index - (1 << nodeLevel);
    }

    public getLeftChildIndex(index: number): number | null {
        if (
            !Number.isInteger(index) ||
            index < 0 ||
            index >= this.nodes.length ||
            this.isLeafIndex(index)
        ) {
            return null;
        }
        const nodeLevel = this.level(index);
        return index - (1 << (nodeLevel - 1));
    }

    public getRightChildIndex(index: number): number | null {
        if (
            !Number.isInteger(index) ||
            index < 0 ||
            index >= this.nodes.length ||
            this.isLeafIndex(index)
        ) {
            return null;
        }
        const nodeLevel = this.level(index);
        return index + (1 << (nodeLevel - 1));
    }

    public directPath(leafIndex: number): number[] {
        this.assertValidLeafIndex(leafIndex);
        const root = this.rootIndex;
        if (root === null || leafIndex === root) {
            return [];
        }
        const path: number[] = [];
        let current: number | null = leafIndex;
        while (current !== null && current !== root) {
            current = this.getParentIndex(current);
            if (current !== null) {
                path.push(current);
            }
        }
        return path;
    }

    public copath(leafIndex: number): number[] {
        this.assertValidLeafIndex(leafIndex);
        const root = this.rootIndex;
        if (root === null || leafIndex === root) {
            return [];
        }
        const copathIndices: number[] = [];
        let current: number | null = leafIndex;
        while (current !== null && current !== root) {
            const parent = this.getParentIndex(current);
            if (parent === null) {
                break;
            }
            const left = this.getLeftChildIndex(parent);
            const right = this.getRightChildIndex(parent);
            if (left === null || right === null) {
                break;
            }
            const sibling = current === left ? right : left;
            if (sibling < this.nodes.length) {
                copathIndices.push(sibling);
            }
            current = parent;
        }
        return copathIndices;
    }
    public resolution(nodeIndex: number): number[] {
        if (!Number.isInteger(nodeIndex) || nodeIndex < 0 || nodeIndex >= this.nodes.length) {
            return [];
        }
        const node = this.nodes[nodeIndex];
        if (node === undefined) {
            return [];
        }
        if (node.kind === "leaf") {
            return node.isBlank ? [] : [nodeIndex];
        }
        if (!node.isBlank) {
            return [nodeIndex, ...node.unmergedLeaves];
        }
        const left = this.getLeftChildIndex(nodeIndex);
        const right = this.getRightChildIndex(nodeIndex);
        const leftResolution = left !== null ? this.resolution(left) : [];
        const rightResolution = right !== null ? this.resolution(right) : [];
        return [...leftResolution, ...rightResolution];
    }

    public addLeaf(secret: LeafSecret, publicData: LeafPublic): number {
        const newLeafIndex = this.leafCount * 2;
        while (this.nodes.length <= newLeafIndex) {
            const idx = this.nodes.length;
            if (idx % 2 === 0) {
                this.nodes.push({
                    kind: "leaf",
                    isBlank: true,
                    secret: null,
                    publicData: null,
                });
            } else {
                this.nodes.push({
                    kind: "parent",
                    isBlank: true,
                    secret: null,
                    publicData: null,
                    unmergedLeaves: [],
                });
            }
        }
        this.nodes[newLeafIndex] = {
            kind: "leaf",
            isBlank: false,
            secret,
            publicData,
        };
        for (const ancestorIndex of this.directPath(newLeafIndex)) {
            const ancestor = this.nodes[ancestorIndex];
            if (ancestor !== undefined && ancestor.kind === "parent" && !ancestor.isBlank) {
                if (!ancestor.unmergedLeaves.includes(newLeafIndex)) {
                    ancestor.unmergedLeaves.push(newLeafIndex);
                }
            }
        }
        return newLeafIndex;
    }

    public removeLeaf(leafIndex: number): void {
        this.assertValidLeafIndex(leafIndex);
        this.nodes[leafIndex] = {
            kind: "leaf",
            isBlank: true,
            secret: null,
            publicData: null,
        };
        for (const ancestorIndex of this.directPath(leafIndex)) {
            const ancestor = this.nodes[ancestorIndex];
            if (ancestor !== undefined && ancestor.kind === "parent") {
                this.nodes[ancestorIndex] = {
                    kind: "parent",
                    isBlank: true,
                    secret: null,
                    publicData: null,
                    unmergedLeaves: [],
                };
            }
        }
    }
    public applyUpdatePath<Encrypted>(
        leafIndex: number,
        leafSecret: LeafSecret,
        callbacks: UpdatePathCallbacks<
            LeafSecret,
            LeafPublic,
            ParentSecret,
            ParentPublic,
            Encrypted
        >,
    ): UpdatePathResult<ParentPublic, Encrypted> {
        this.assertValidLeafIndex(leafIndex);
        const existingLeaf = this.nodes[leafIndex];
        if (existingLeaf === undefined || existingLeaf.kind !== "leaf") {
            throw new RangeError(`Leaf node not initialized at index: ${leafIndex}`);
        }
        const path = this.directPath(leafIndex);
        const copathIndices = this.copath(leafIndex);
        const updatedParents: Array<{
            nodeIndex: number;
            secret: ParentSecret;
            publicData: ParentPublic;
        }> = [];
        const encryptedPathSecrets: EncryptedPathTarget<Encrypted>[] = [];
        if (path.length > 0) {
            const firstParentIndex = path[0];
            if (firstParentIndex === undefined) {
                throw new Error("Unexpected empty first parent on non-empty direct path");
            }
            let currentSecret: ParentSecret = callbacks.deriveInitialParentSecret(
                leafSecret,
                firstParentIndex,
            );
            for (let i = 0; i < path.length; i += 1) {
                const parentIndex = path[i];
                if (parentIndex === undefined) {
                    continue;
                }
                if (i > 0) {
                    currentSecret = callbacks.deriveNextParentSecret(currentSecret, parentIndex);
                }
                const publicData = callbacks.toParentPublic(currentSecret, parentIndex);
                updatedParents.push({
                    nodeIndex: parentIndex,
                    secret: currentSecret,
                    publicData,
                });

                const copathNodeIndex = copathIndices[i];
                if (copathNodeIndex !== undefined) {
                    const recipients = this.resolution(copathNodeIndex);
                    for (const recipientNodeIndex of recipients) {
                        const ciphertext = callbacks.encryptSecretForNode(
                            recipientNodeIndex,
                            currentSecret,
                        );
                        encryptedPathSecrets.push({
                            copathNodeIndex,
                            recipientNodeIndex,
                            ciphertext,
                        });
                    }
                }
            }
        }
        this.nodes[leafIndex] = {
            kind: "leaf",
            isBlank: false,
            secret: leafSecret,
            publicData: callbacks.toLeafPublic(leafSecret),
        };
        for (const item of updatedParents) {
            this.nodes[item.nodeIndex] = {
                kind: "parent",
                isBlank: false,
                secret: item.secret,
                publicData: item.publicData,
                unmergedLeaves: [],
            };
        }
        return {
            pathNodeIndices: path,
            updatedParentPublics: updatedParents.map(({ nodeIndex, publicData }) => ({
                nodeIndex,
                publicData,
            })),
            encryptedPathSecrets,
        };
    }

    private assertValidLeafIndex(leafIndex: number): void {
        if (
            !Number.isInteger(leafIndex) ||
            leafIndex < 0 ||
            leafIndex % 2 !== 0 ||
            leafIndex >= this.nodes.length
        ) {
            throw new RangeError(`Invalid leaf index: ${leafIndex}`);
        }
    }

    private rootIndexForLeafCount(leafCount: number): number {
        const width = 2 * (leafCount - 1) + 1;
        const bitLength = 32 - Math.clz32(width);
        return (1 << (bitLength - 1)) - 1;
    }
}