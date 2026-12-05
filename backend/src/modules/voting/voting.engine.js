export const calculateVoteResult = (
  options,
  ballots
) => {
  if (!Array.isArray(options) || options.length < 2) {
    throw new Error(
      "At least two voting options are required"
    );
  }

  const optionIds = options.map(
    (option) => String(option._id)
  );

  if (
    new Set(optionIds).size !== optionIds.length
  ) {
    throw new Error("Duplicate voting option IDs");
  }

  const counts = new Map(
    optionIds.map((id) => [id, 0])
  );

  const voters = new Set();

  for (const ballot of ballots) {
    const optionId = String(ballot.optionId);
    const userId = String(ballot.userId);

    if (!counts.has(optionId)) {
      throw new Error(
        "Ballot references an unknown option"
      );
    }

    if (voters.has(userId)) {
      throw new Error(
        "Duplicate participant ballot detected"
      );
    }

    voters.add(userId);

    counts.set(
      optionId,
      counts.get(optionId) + 1
    );
  }

  const results = options.map((option) => ({
    optionId: String(option._id),
    count: counts.get(String(option._id)),
  }));

  // Do not select a winner when nobody voted
  if (ballots.length === 0) {
    return {
      winningOptionId: null,
      totalVotes: 0,
      isTie: false,
      results,
    };
  }

  const highestCount = Math.max(
    ...results.map((result) => result.count)
  );

  const tiedOptions = results.filter(
    (result) => result.count === highestCount
  );

  // Stable candidate order determines tie winner
  const winner = tiedOptions[0];

  return {
    winningOptionId: winner.optionId,
    totalVotes: ballots.length,
    isTie: tiedOptions.length > 1,
    results,
  };
};