import { fireEvent, render, screen } from "@testing-library/react";
import { RelationshipPets } from "@/components/RelationshipPets";

describe("RelationshipPets", () => {
  it("shows one pet at a time and switches with the pet buttons", () => {
    render(
      <RelationshipPets monthlyDateCount={1} monthLabel="Diciembre" specialDateToday={false} />,
    );

    expect(screen.getByAltText("Luna esperando planes")).toBeInTheDocument();
    expect(screen.queryByAltText("Simon esperando planes")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Simon" }));

    expect(screen.getByAltText("Simon esperando planes")).toBeInTheDocument();
    expect(screen.queryByAltText("Luna esperando planes")).not.toBeInTheDocument();
  });
});
