export type Chunk = {
	articleRef: string; // 'Art. 3' or 'Art. 3 Abs. 2'
	content: string;
};

export type Source = {
	articleRef: string;
	content: string;
	url: string;
	similarity: number;
};

export type AskResponse = {
	queryId: string;
	answer: string;
	sources: Source[];
};
